// GET /api/console/coaching/students 계약 검증(W9 학생 고르기). 범위 안 재학생과 처음 열 학생.

import { coachingStudentsResponseSchema } from "@winning/shared/console/coaching/students.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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

const route = { app, path: "/api/console/coaching/students" };
const get = (query: Record<string, string> = {}) =>
  callRoute(route, { method: "GET", query });

const row = (over: Record<string, unknown>) => ({
  tenant_id: "tenant-1",
  school_year: 2026,
  status: "active",
  grade: "고2",
  class_id: "c-A",
  number: 1,
  ...over,
});

const ok = async (query: Record<string, string> = {}) => {
  const r = await get(query);
  expect(r.status).toBe(200);
  return coachingStudentsResponseSchema.parse(r.body);
};

// 이름 가림은 사이트가 정한다. 가린 이름을 검증하는 이 파일은 스쿨멘토로 고정한다.
afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        row({ student_id: "s1", number: 7 }),
        row({ student_id: "s2", number: 2 }),
        row({ student_id: "s3", class_id: "c-B", number: 1 }),
        row({ student_id: "s4", status: "graduated" }),
        row({ student_id: "s5", tenant_id: "tenant-2", class_id: "c-X" }),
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
          group_id: null,
          name: "3",
        },
        {
          id: "c-B",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고2",
          group_id: null,
          name: "4",
        },
      ],
      f,
    );
  kit.state.rows.class_groups = () => [];
  kit.state.rows.student_extra_classes = () => [];
  kit.state.rows.profiles = (f) =>
    matchRows(
      [
        { id: "s1", name: "김서연" },
        { id: "s2", name: "윤하린" },
        { id: "s3", name: "이서준" },
      ],
      f,
    );
  // s1 은 학습진단과 목표관리를 모두 쓰고, s2 는 학습진단만 쓴다.
  kit.state.rows.diagnosis_attempts = (f) =>
    matchRows(
      [
        { id: "d1", profile_id: "s1" },
        { id: "d2", profile_id: "s2" },
      ],
      f,
    );
  kit.state.rows.goal_students = (f) => matchRows([{ profile_id: "s1" }], f);
  for (const t of [
    "growth_profiles",
    "growth_reports",
    "performance_sessions",
    "selfeval_sessions",
    "inquiry_sessions",
  ]) {
    kit.state.rows[t] = () => [];
  }
});

describe("GET /api/console/coaching/students", () => {
  test("a school admin gets the tenant's active students by grade, class and number with masked names", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const body = coachingStudentsResponseSchema.parse(r.body);
    expect(body.students.map((s) => s.studentId)).toEqual(["s2", "s1", "s3"]);
    expect(body.students.map((s) => s.name)).toEqual([
      "윤*린",
      "김*연",
      "이*준",
    ]);
    expect(body.students[1]).toMatchObject({
      grade: "고2",
      className: "3",
      classId: "c-A",
      number: 7,
      usesDiagnosis: true,
      usesGoal: true,
    });
  });

  test("a student without a grade (premium member) is listed last with grade null", async () => {
    const enrolled = kit.state.rows.student_enrollments;
    kit.state.rows.student_enrollments = (f) => [
      ...((enrolled?.(f) ?? []) as Record<string, unknown>[]),
      ...matchRows([row({ student_id: "s6", grade: null })], f),
    ];
    const body = await ok();
    expect(body.students.map((s) => [s.studentId, s.grade])).toEqual([
      ["s2", "고2"],
      ["s1", "고2"],
      ["s3", "고2"],
      ["s6", null],
    ]);
  });

  test("masked names that collide inside one class get a trailing star, other classes do not (#233)", async () => {
    kit.state.rows.profiles = (f) =>
      matchRows(
        [
          { id: "s1", name: "김서연" },
          { id: "s2", name: "김하연" },
          { id: "s3", name: "김도연" },
        ],
        f,
      );
    const body = await ok();
    expect(
      Object.fromEntries(body.students.map((s) => [s.studentId, s.name])),
    ).toEqual({ s1: "김*연*", s2: "김*연*", s3: "김*연" });
  });

  test("a homeroom gets only the own classes with real names", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-B"],
    });
    const body = await ok();
    expect(body.students.map((s) => [s.studentId, s.name])).toEqual([
      ["s3", "이서준"],
    ]);
  });

  test("a homeroom whose class is only an extra class of a student sees that student once", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-B"],
    });
    kit.state.rows.student_extra_classes = (f) =>
      matchRows(
        [
          {
            tenant_id: "tenant-1",
            school_year: 2026,
            student_id: "s1",
            class_id: "c-B",
          },
        ],
        f,
      );
    const body = await ok();
    expect(body.students.map((s) => [s.studentId, s.classId])).toEqual([
      ["s1", "c-A"],
      ["s3", "c-B"],
    ]);
    // 추가 반으로만 보이는 s1 은 번호를 받지 않고, 담당 학급의 s3 는 실제 번호를 갖는다.
    expect(body.students.map((s) => [s.studentId, s.number])).toEqual([
      ["s1", null],
      ["s3", 1],
    ]);
  });

  test("a homeroom with neither a primary nor an extra class sees no student", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-none"],
    });
    kit.state.rows.student_extra_classes = (f) =>
      matchRows(
        [
          {
            tenant_id: "tenant-1",
            school_year: 2026,
            student_id: "s1",
            class_id: "c-B",
          },
        ],
        f,
      );
    expect((await ok()).students).toEqual([]);
  });

  test("the first student to open is the first one who uses both the diagnosis and the goal service, else the first student", async () => {
    expect((await ok()).defaultStudentId).toBe("s1");
    kit.state.rows.goal_students = () => [];
    expect((await ok()).defaultStudentId).toBe("s2");
  });

  test("no student leaves the default empty", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-none"],
    });
    const body = await ok();
    expect(body).toEqual({ students: [], defaultStudentId: null });
  });

  test("q matches the real name on the server before the name is masked", async () => {
    const body = await ok({ q: "이서준" });
    expect(body.students.map((s) => [s.studentId, s.name])).toEqual([
      ["s3", "이*준"],
    ]);
    const none = await ok({ q: "없는이름" });
    expect(none).toEqual({ students: [], defaultStudentId: null });
  });

  test("a non-homeroom actor's q matches only the exact full name, a homeroom keeps the partial match (decision 61)", async () => {
    expect((await ok({ q: "서준" })).students).toEqual([]);
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-B"],
    });
    const body = await ok({ q: "서준" });
    expect(body.students.map((s) => s.studentId)).toEqual(["s3"]);
  });

  test("q does not widen the scope of a homeroom", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-B"],
    });
    const body = await ok({ q: "서연" });
    expect(body.students).toEqual([]);
  });

  test("an empty q lists everyone like no q", async () => {
    const body = await ok({ q: "" });
    expect(body.students.map((s) => s.studentId)).toEqual(["s2", "s1", "s3"]);
  });

  test("POST is 405", async () => {
    const r = await callRoute(route, { method: "POST", body: {} });
    expect(r.status).toBe(405);
  });
});
