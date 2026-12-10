// GET /api/console/students/enrollment-history 계약 검증(W13a 학년도별 이력 창). 이름은 창 제목에 실명으로 쓴다(결정 35).

import { beforeEach, describe, expect, test, vi } from "vitest";
import { enrollmentHistoryResponseSchema } from "../../../../shared/console/students/enrollment-history.js";
import { callRoute } from "../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "../../../_lib/console/consoleTestKit.js";
import {
  gateReads,
  type ReadGate,
} from "../../../_lib/console/readGateTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  gate: null as ReadGate | null,
}));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.gate?.admin ?? createFakeAdmin(kit.state),
}));

import { app } from "../../app.js";

const route = { app, path: "/api/console/students/enrollment-history" };
const get = (query: Record<string, string>) =>
  callRoute(route, { method: "GET", query });

const row = (over: Record<string, unknown>) => ({
  tenant_id: "tenant-1",
  status: "active",
  number: null,
  ...over,
});

beforeEach(() => {
  kit.gate = null;
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학원" });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        row({
          id: "e1",
          student_id: "s1",
          school_year: 2026,
          grade: "고2",
          class_id: "c-A",
          number: 1,
        }),
        row({
          id: "e2",
          student_id: "s1",
          school_year: 2025,
          grade: "고1",
          class_id: "c-old",
          number: 4,
        }),
        row({
          id: "e3",
          student_id: "s2",
          school_year: 2026,
          grade: "고2",
          class_id: "c-Z",
          number: 2,
        }),
        row({
          id: "e4",
          student_id: "s3",
          school_year: 2026,
          grade: null,
          class_id: null,
        }),
        row({
          id: "e5",
          student_id: "s4",
          tenant_id: "tenant-2",
          school_year: 2026,
          grade: "고2",
          class_id: "c-X",
        }),
      ],
      f,
    );
  kit.state.rows.classes = (f) =>
    matchRows(
      [
        {
          id: "c-A",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고2",
          group_id: "g-1",
          name: "3",
        },
        {
          id: "c-old",
          tenant_id: "tenant-1",
          school_year: 2025,
          grade: "고1",
          group_id: null,
          name: "5",
        },
        {
          id: "c-Z",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고2",
          group_id: null,
          name: "9",
        },
      ],
      f,
    );
  kit.state.rows.class_groups = (f) =>
    matchRows([{ id: "g-1", tenant_id: "tenant-1", name: "A레벨" }], f);
  kit.state.rows.profiles = (f) =>
    matchRows(
      [
        { id: "s1", name: "김서연" },
        { id: "s2", name: "한예준" },
      ],
      f,
    );
  kit.state.rows.performance_sessions = (f) =>
    matchRows([{ id: "p1", profile_id: "s1" }], f);
  kit.state.rows.selfeval_sessions = (f) =>
    matchRows([{ id: "v1", profile_id: "s1" }], f);
  kit.state.rows.goal_students = (f) => matchRows([{ profile_id: "s1" }], f);
  for (const t of [
    "diagnosis_attempts",
    "growth_profiles",
    "growth_reports",
    "inquiry_sessions",
  ]) {
    kit.state.rows[t] = () => [];
  }
});

describe("GET /api/console/students/enrollment-history", () => {
  test("school admin gets the real name, the linked services in display order and the years newest first with the current one flagged", async () => {
    const r = await get({ studentId: "s1" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      studentId: "s1",
      name: "김서연",
      linkedServices: ["goal", "performance", "selfeval"],
      years: [
        {
          schoolYear: 2026,
          grade: "고2",
          groupName: "A레벨",
          className: "3",
          number: 1,
          current: true,
        },
        {
          schoolYear: 2025,
          grade: "고1",
          groupName: null,
          className: "5",
          number: 4,
          current: false,
        },
      ],
      canOpenCoaching: true,
    });
    expect(enrollmentHistoryResponseSchema.safeParse(r.body).success).toBe(
      true,
    );
  });

  test("a student without a class still has a year row with empty class fields", async () => {
    const r = await get({ studentId: "s3" });
    expect(r.status).toBe(200);
    expect((r.body as { years: unknown[] }).years).toEqual([
      {
        schoolYear: 2026,
        grade: null,
        groupName: null,
        className: null,
        number: null,
        current: true,
      },
    ]);
  });

  test("a homeroom reads a student of own class and may open coaching", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-A"],
    });
    const r = await get({ studentId: "s1" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ canOpenCoaching: true });
  });

  test("a homeroom cannot read a student of another class, the pool, another tenant or a missing one (404)", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-A"],
    });
    for (const studentId of ["s2", "s3", "s4", "ghost"]) {
      expect(await get({ studentId })).toMatchObject({
        status: 404,
        body: { code: "NOT_FOUND", detail: "대상을 찾을 수 없습니다." },
      });
    }
  });

  test("a homeroom whose only link is the student's extra class gets 404, an admin still reads", async () => {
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
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-A"],
    });

    expect(await get({ studentId: "s2" })).toMatchObject({
      status: 404,
      body: { code: "NOT_FOUND" },
    });

    kit.state.actor = schoolAdminActor();
    expect((await get({ studentId: "s2" })).status).toBe(200);
  });

  test("a school admin cannot read another tenant's student (404)", async () => {
    expect((await get({ studentId: "s4" })).status).toBe(404);
  });

  test("starts the tenant read, class index, names and service usage together", async () => {
    kit.gate = gateReads(createFakeAdmin(kit.state), ["tenants"]);
    const pending = get({ studentId: "s1" });

    await vi.waitFor(
      () => {
        const started = kit.state.reads.map((r) => r.table);
        expect(started).toContain("tenants");
        expect(started).toContain("classes");
        expect(started).toContain("profiles");
        expect(started).toContain("goal_students");
      },
      { timeout: 300 },
    );
    kit.gate.release();
    expect((await pending).status).toBe(200);
  });

  test("a missing studentId is a 400", async () => {
    const r = await get({});
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
