// POST, DELETE /api/console/students/flag 계약 검증(W6a 특이학생 지정과 해제, 사 #147).

import { flagResponseSchema } from "@winning/shared/console/students/flag.js";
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

const route = { app, path: "/api/console/students/flag" };
const call = (method: "POST" | "DELETE", studentId = "s1") =>
  method === "POST"
    ? callRoute(route, { method, body: studentId ? { studentId } : {} })
    : callRoute(route, { method, query: studentId ? { studentId } : {} });

const ENROLLMENTS = [
  {
    tenant_id: "tenant-1",
    student_id: "s1",
    school_year: 2026,
    status: "active",
    class_id: "c-A",
  },
  {
    tenant_id: "tenant-1",
    student_id: "s2",
    school_year: 2026,
    status: "active",
    class_id: "c-B",
  },
  {
    tenant_id: "tenant-2",
    student_id: "s3",
    school_year: 2026,
    status: "active",
    class_id: "c-X",
  },
];

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor({
    kind: "homeroom",
    class_ids: ["c-A"],
    teacher_id: "teacher-1",
  });
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  kit.state.rows.student_enrollments = (f) => matchRows(ENROLLMENTS, f);
  kit.state.rows.student_extra_classes = () => [];
});

describe("POST /api/console/students/flag", () => {
  test("a homeroom flags a student of own class and the flag and an audit record are written", async () => {
    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ flagged: true });
    expect(flagResponseSchema.safeParse(r.body).success).toBe(true);
    expect(kit.state.upserts).toEqual([
      {
        table: "student_flags",
        row: {
          student_id: "s1",
          tenant_id: "tenant-1",
          flagged_teacher_id: "teacher-1",
        },
        onConflict: "tenant_id,student_id",
        ignoreDuplicates: true,
      },
    ]);
    expect(kit.state.inserts[0]).toMatchObject({
      table: "admin_access_logs",
      row: {
        action: "update",
        resource_key: "studentFlag",
        target_id: "s1",
        meta: { flagged: true },
      },
    });
  });

  test("a duplicate error is never swallowed because the key holds the tenant and a clash would hide another tenant's row", async () => {
    kit.state.insertErrors.student_flags = { code: "23505" };

    expect((await call("POST")).status).toBe(500);
  });

  test("a student who left the current school year is 404", async () => {
    kit.state.rows.student_enrollments = (f) =>
      matchRows([{ ...ENROLLMENTS[0], status: "graduated" }], f);

    expect((await call("POST")).status).toBe(404);
    expect(kit.state.upserts).toEqual([]);
  });

  test("a student of another class, another tenant or nobody is 404 and writes nothing", async () => {
    for (const studentId of ["s2", "s3", "nobody"]) {
      const r = await call("POST", studentId);
      expect(r.status).toBe(404);
      expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    }
    expect(kit.state.upserts).toEqual([]);
    expect(kit.state.inserts).toEqual([]);
  });

  test("a school admin flags any student of the tenant, a missing id is 400", async () => {
    kit.state.actor = schoolAdminActor();

    expect((await call("POST", "s2")).status).toBe(200);
    const missing = await call("POST", "");
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect((await call("DELETE", "")).status).toBe(400);
  });

  test("a homeroom of an extra class of the student flags and unflags, a teacher with neither class is 404", async () => {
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

    expect((await call("POST", "s2")).status).toBe(200);
    expect((await call("DELETE", "s2")).status).toBe(200);

    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-Z"],
      teacher_id: "teacher-9",
    });
    expect((await call("POST", "s2")).status).toBe(404);
  });

  test("a failing audit write fails the request", async () => {
    kit.state.insertErrors.admin_access_logs = { message: "down" };

    expect((await call("POST")).status).toBe(500);
  });

  test("a database failure other than a duplicate is a 500", async () => {
    kit.state.insertErrors.student_flags = { code: "XX000" };

    expect((await call("POST")).status).toBe(500);
  });
});

describe("other methods", () => {
  test("are refused with the allowed methods", async () => {
    const r = await callRoute(route, { method: "GET" });

    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("DELETE, POST");
  });
});

describe("DELETE /api/console/students/flag", () => {
  test("removes the flag of a student in scope scoped to the tenant and audits it", async () => {
    const r = await call("DELETE");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ flagged: false });
    expect(kit.state.deletes).toEqual([
      {
        table: "student_flags",
        filters: { tenant_id: "tenant-1", student_id: "s1" },
      },
    ]);
    expect(kit.state.inserts[0]).toMatchObject({
      row: { resource_key: "studentFlag", meta: { flagged: false } },
    });
  });

  test("a student out of scope is 404 and nothing is deleted", async () => {
    expect((await call("DELETE", "s2")).status).toBe(404);
    expect(kit.state.deletes).toEqual([]);
  });
});
