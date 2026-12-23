// PUT /api/console/counsel-status 계약 검증(W10 상담 상태, 교 #51, 결정 2). 상태는 절대값으로 정한다.

import { counselStatusResponseSchema } from "@winning/shared/console/counsel-status.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/console/counsel-status" };
const put = (body: unknown) => callRoute(route, { method: "PUT", body });

const enrollment = (student_id: string, class_id: string, grade: string) => ({
  tenant_id: "tenant-1",
  student_id,
  school_year: 2026,
  status: "active",
  grade,
  class_id,
  number: 1,
});

const setCalls: Record<string, unknown>[] = [];
let setResult: Record<string, unknown>;

beforeEach(() => {
  setCalls.length = 0;
  setResult = {
    previous_status: "unset",
    current_status: "scheduled",
    status_changed_at: "2026-11-05T00:00:00Z",
  };
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor({
    kind: "homeroom",
    class_ids: ["c-3"],
    teacher_id: "teacher-1",
  });
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        enrollment("s1", "c-3", "고3"),
        enrollment("s2", "c-4", "고3"),
        enrollment("s3", "c-3", "고2"),
        { ...enrollment("s4", "c-x", "고3"), tenant_id: "tenant-2" },
      ],
      f,
    );
  const cls = (id: string, grade: string) => ({
    id,
    tenant_id: "tenant-1",
    school_year: 2026,
    grade,
    group_id: null,
    name: id,
  });
  kit.state.rows.classes = (f) =>
    matchRows([cls("c-3", "고3"), cls("c-4", "고3"), cls("c-x", "고3")], f);
  kit.state.rows.class_groups = () => [];
  kit.state.rows.student_extra_classes = () => [];
  kit.state.rpc.fn_set_counsel_status = (args) => {
    setCalls.push(args);
    return { data: [setResult], error: null };
  };
});

describe("PUT /api/console/counsel-status", () => {
  test("a homeroom of an extra class of the student sets the status, a teacher with neither class is 404", async () => {
    kit.state.rows.student_extra_classes = (f) =>
      matchRows(
        [
          {
            tenant_id: "tenant-1",
            student_id: "s2",
            school_year: 2026,
            class_id: "c-3",
          },
        ],
        f,
      );

    const ok = await put({ studentId: "s2", status: "scheduled" });
    expect(ok.status).toBe(200);
    expect(setCalls).toHaveLength(1);

    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-Z"],
      teacher_id: "teacher-9",
    });
    const denied = await put({ studentId: "s2", status: "scheduled" });
    expect(denied.status).toBe(404);
    expect(setCalls).toHaveLength(1);
  });

  test("a homeroom sets the status of a grade-3 student of own class for the current school year and an audit record is written", async () => {
    const r = await put({ studentId: "s1", status: "scheduled" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      status: "scheduled",
      changedAt: "2026-11-05T00:00:00Z",
    });
    expect(counselStatusResponseSchema.safeParse(r.body).success).toBe(true);
    expect(setCalls).toEqual([
      {
        p_tenant_id: "tenant-1",
        p_student_id: "s1",
        p_school_year: 2026,
        p_status: "scheduled",
        p_changed_by: "teacher-1",
      },
    ]);
    expect(kit.state.inserts[0]).toMatchObject({
      table: "admin_access_logs",
      row: {
        action: "update",
        resource_key: "counselStatus",
        target_id: "s1",
        meta: { from: "unset", to: "scheduled" },
      },
    });
  });

  test("the audit from value is the previous value the single database call reports, so a concurrent change is never misrecorded", async () => {
    setResult = {
      previous_status: "scheduled",
      current_status: "needed",
      status_changed_at: "2026-11-05T00:00:00Z",
    };

    const r = await put({ studentId: "s1", status: "needed" });

    expect(r.status).toBe(200);
    expect(kit.state.inserts[0]).toMatchObject({
      row: { meta: { from: "scheduled", to: "needed" } },
    });
  });

  test("sending the same status again keeps the change date and leaves an unchanged audit record", async () => {
    setResult = {
      previous_status: "done",
      current_status: "done",
      status_changed_at: "2026-11-01T00:00:00Z",
    };

    const r = await put({ studentId: "s1", status: "done" });

    expect(r.body).toEqual({
      status: "done",
      changedAt: "2026-11-01T00:00:00Z",
    });
    expect(kit.state.inserts).toHaveLength(1);
    expect(kit.state.inserts[0]).toMatchObject({
      row: { meta: { from: "done", to: "done", unchanged: true } },
    });
  });

  test("setting unset on a student who never had a status reports a null change date", async () => {
    setResult = {
      previous_status: "unset",
      current_status: "unset",
      status_changed_at: null,
    };

    const r = await put({ studentId: "s1", status: "unset" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: "unset", changedAt: null });
  });

  test("a student of another class, another tenant, not in grade 3, out of the current year or nobody is 404 and writes nothing", async () => {
    kit.state.rows.student_enrollments = (f) =>
      matchRows(
        [
          enrollment("s1", "c-3", "고3"),
          enrollment("s2", "c-4", "고3"),
          enrollment("s3", "c-3", "고2"),
          { ...enrollment("s4", "c-x", "고3"), tenant_id: "tenant-2" },
          { ...enrollment("s5", "c-3", "고3"), status: "graduated" },
        ],
        f,
      );
    for (const studentId of ["s2", "s3", "s4", "s5", "nobody"]) {
      const r = await put({ studentId, status: "done" });
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({
        code: "NOT_FOUND",
        detail: "대상을 찾을 수 없습니다.",
      });
    }
    expect(setCalls).toEqual([]);
    expect(kit.state.inserts).toEqual([]);
  });

  test("a school admin sets any grade-3 student of the tenant", async () => {
    kit.state.actor = schoolAdminActor();

    expect((await put({ studentId: "s2", status: "done" })).status).toBe(200);
  });

  test("an unknown status or a missing student id is 400", async () => {
    const bodies = [
      { studentId: "s1", status: "later" },
      { studentId: "s1" },
      { status: "done" },
      { studentId: "", status: "done" },
    ];
    for (const body of bodies) {
      const r = await put(body);
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    }
  });

  test("a failing audit write or database write fails the request", async () => {
    kit.state.insertErrors.admin_access_logs = { message: "down" };
    expect((await put({ studentId: "s1", status: "done" })).status).toBe(500);

    kit.state.insertErrors = {};
    kit.state.rpc.fn_set_counsel_status = () => ({
      data: null,
      error: { message: "down" },
    });
    expect((await put({ studentId: "s1", status: "done" })).status).toBe(500);
  });

  test("other methods are refused", async () => {
    const r = await callRoute(route, { method: "POST", body: {} });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("PUT");
  });
});
