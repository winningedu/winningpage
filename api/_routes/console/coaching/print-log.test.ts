// POST /api/console/coaching/print-log 계약 검증(교 #234). 코칭 PDF 를 열 때 접근 로그를 남긴다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { printLogResponseSchema } from "../../../../shared/console/coaching/print-log.js";
import { callRoute } from "../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "../../app.js";

const route = { app, path: "/api/console/coaching/print-log" };
const post = (body: unknown) => callRoute(route, { method: "POST", body });

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor({
    kind: "homeroom",
    class_ids: ["c-A"],
    teacher_id: "t-home",
  });
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        {
          tenant_id: "tenant-1",
          school_year: 2026,
          status: "active",
          student_id: "s1",
          grade: "고2",
          class_id: "c-A",
          number: 1,
        },
        {
          tenant_id: "tenant-1",
          school_year: 2026,
          status: "active",
          student_id: "s2",
          grade: "고2",
          class_id: "c-B",
          number: 2,
        },
      ],
      f,
    );
  kit.state.rows.student_extra_classes = () => [];
});

describe("POST /api/console/coaching/print-log", () => {
  test("writes one export audit record for the student", async () => {
    const r = await post({ studentId: "s1" });
    expect(r.status).toBe(200);
    expect(printLogResponseSchema.parse(r.body)).toEqual({});
    expect(r.headers["cache-control"]).toBe("no-store");
    const logs = kit.state.inserts.filter(
      (i) => i.table === "admin_access_logs",
    );
    expect(logs).toHaveLength(1);
    expect(logs[0]?.row).toMatchObject({
      action: "export",
      resource_key: "coachingPdf",
      target_id: "s1",
      tenant_id: "tenant-1",
      teacher_id: "t-home",
    });
  });

  test("a school admin may print any student of the tenant", async () => {
    kit.state.actor = schoolAdminActor();
    expect((await post({ studentId: "s2" })).status).toBe(200);
  });

  test("a read-only proxy may still print (the POST changes no data)", async () => {
    kit.state.actor = {
      ...schoolAdminActor(),
      kind: "hq_proxy",
      teacher_id: null,
      proxy_session_id: "ps-1",
    };
    kit.state.rows.proxy_sessions = () => ({ reason: "read_only" });
    expect((await post({ studentId: "s1" })).status).toBe(200);
  });

  test("a homeroom of an extra class of the student writes the print record, a teacher with neither class is 404", async () => {
    kit.state.rows.student_extra_classes = (f) =>
      matchRows(
        [
          {
            tenant_id: "tenant-1",
            student_id: "s2",
            school_year: 2026,
            class_id: "c-A",
          },
        ],
        f,
      );
    expect((await post({ studentId: "s2" })).status).toBe(200);
    expect(kit.state.inserts).toHaveLength(1);

    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-Z"],
      teacher_id: "t-home",
    });
    expect((await post({ studentId: "s2" })).status).toBe(404);
    expect(kit.state.inserts).toHaveLength(1);
  });

  test("a student out of scope is 404 NOT_FOUND and leaves no record", async () => {
    const r = await post({ studentId: "s2" });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(kit.state.inserts).toEqual([]);
  });

  test("a missing studentId is 400 VALIDATION_FAILED", async () => {
    const r = await post({});
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(kit.state.inserts).toEqual([]);
  });

  test("a failed audit write is a 500, so a print is never unrecorded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.insertErrors.admin_access_logs = { code: "XX000" };
    expect((await post({ studentId: "s1" })).status).toBe(500);
  });

  test("GET is 405", async () => {
    const r = await callRoute(route, { method: "GET" });
    expect(r.status).toBe(405);
  });
});
