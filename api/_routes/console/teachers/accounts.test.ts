// GET /api/console/teachers/accounts 계약 검증(W16 교사 계정 관리).
// 계정이 있는 교사만, 학교 관리자 먼저 이어서 학년과 반 순으로 싣는다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { accountsResponseSchema } from "../../../../shared/console/teachers/accounts.js";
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

const route = { app, path: "/api/console/teachers/accounts" };

const T = "tenant-1";
const TEACHERS = [
  {
    id: "t-park",
    tenant_id: T,
    name: "박지훈",
    phone: "01012345678",
    role: "homeroom",
    status: "active",
    login_id: "SM26HB83K7MPQ2",
    profile_id: "p-park",
    created_at: "2026-02-25T00:30:00Z",
    deleted_at: null,
  },
  {
    id: "t-lee",
    tenant_id: T,
    name: "이수민",
    phone: "01012341234",
    role: "homeroom",
    status: "active",
    login_id: "SM26HB83W5ZQ7H",
    profile_id: null,
    deleted_at: null,
  },
  {
    id: "t-choi",
    tenant_id: T,
    name: "최민정",
    phone: "01099995678",
    role: "school_admin",
    status: "active",
    login_id: "SM26HB83R4TXW9",
    profile_id: "p-choi",
    created_at: "2026-02-20T00:30:00Z",
    deleted_at: null,
  },
  {
    id: "t-gone",
    tenant_id: T,
    name: "삭제된선생",
    phone: "01000000000",
    role: "homeroom",
    status: "active",
    login_id: null,
    profile_id: null,
    deleted_at: "2026-10-01T00:00:00Z",
  },
  {
    id: "t-free",
    tenant_id: T,
    name: "한반없음",
    phone: "01077770000",
    role: "homeroom",
    status: "inactive",
    login_id: "SM26HB83F1FREE",
    profile_id: "p-free",
    created_at: "2026-10-30T00:30:00Z",
    deleted_at: null,
  },
];
const CLASSES = [
  {
    id: "c-2-3",
    tenant_id: T,
    school_year: 2026,
    grade: "고2",
    group_id: null,
    name: "3",
  },
  {
    id: "c-2-5",
    tenant_id: T,
    school_year: 2026,
    grade: "고2",
    group_id: null,
    name: "5",
  },
  {
    id: "c-1-2",
    tenant_id: T,
    school_year: 2026,
    grade: "고1",
    group_id: "g-a",
    name: "2",
  },
  {
    id: "c-1-1",
    tenant_id: T,
    school_year: 2026,
    grade: "고1",
    group_id: null,
    name: "1",
  },
  {
    id: "c-old",
    tenant_id: T,
    school_year: 2025,
    grade: "고3",
    group_id: null,
    name: "1",
  },
];
const ASSIGNMENTS = [
  { tenant_id: T, teacher_id: "t-park", class_id: "c-2-3", is_primary: true },
  { tenant_id: T, teacher_id: "t-park", class_id: "c-2-5", is_primary: false },
  { tenant_id: T, teacher_id: "t-lee", class_id: "c-1-2", is_primary: true },
];
const ENROLLMENTS = [
  { tenant_id: T, school_year: 2026, status: "active", class_id: "c-2-3" },
  { tenant_id: T, school_year: 2026, status: "active", class_id: "c-2-3" },
  { tenant_id: T, school_year: 2026, status: "active", class_id: "c-2-5" },
  { tenant_id: T, school_year: 2026, status: "active", class_id: "c-1-2" },
];

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  kit.state.rows.teachers = (f) => matchRows(TEACHERS, f);
  kit.state.rows.classes = (f) => matchRows(CLASSES, f);
  kit.state.rows.class_groups = (f) =>
    matchRows([{ id: "g-a", tenant_id: T, name: "A레벨" }], f);
  kit.state.rows.teacher_class_assignments = (f) => matchRows(ASSIGNMENTS, f);
  kit.state.rows.student_enrollments = (f) => matchRows(ENROLLMENTS, f);
});

const get = (query: Record<string, string> = {}) =>
  callRoute(route, { method: "GET", query });

describe("GET /api/console/teachers/accounts", () => {
  test("계정이 있는 교사만 학교 관리자 먼저, 이어서 학년과 반 순으로 담당 학급과 상태를 싣는다", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    const body = accountsResponseSchema.parse(r.body);
    expect(body.total).toBe(3);
    expect(body.items.map((i) => i.id)).toEqual(["t-choi", "t-park", "t-free"]);
    expect(body.items[0]).toMatchObject({
      name: "최민정",
      role: "school_admin",
      loginId: "SM26HB83R4TXW9",
      status: "active",
      classes: [],
    });
    expect(body.items[0]).not.toHaveProperty("phone");
    expect(body.items.map((i) => i.phoneLast4)).toEqual([
      "5678",
      "5678",
      "0000",
    ]);
    expect(body.items[1]).toMatchObject({
      name: "박지훈",
      role: "homeroom",
      status: "active",
      passwordSet: false,
      classes: [
        { id: "c-2-3", grade: "고2", name: "3", isPrimary: true },
        { id: "c-2-5", grade: "고2", name: "5", isPrimary: false },
      ],
    });
    expect(body.items[2]).toMatchObject({ status: "inactive" });
  });

  test("등록일은 교사 행이 만들어진 시각(UTC ISO)이다", async () => {
    const r = await get();

    const body = accountsResponseSchema.parse(r.body);
    expect(body.items.map((i) => [i.id, i.createdAt])).toEqual([
      ["t-choi", "2026-02-20T00:30:00.000Z"],
      ["t-park", "2026-02-25T00:30:00.000Z"],
      ["t-free", "2026-10-30T00:30:00.000Z"],
    ]);
  });

  test("최근 로그인은 Auth 의 마지막 로그인 시각이고 한 번도 없거나 읽지 못하면 null 이다", async () => {
    kit.state.auth.getUserById.mockImplementation(async (id: string) => {
      if (id === "p-park") {
        return {
          data: { user: { last_sign_in_at: "2026-11-03T08:15:00Z" } },
          error: null,
        };
      }
      if (id === "p-free")
        return { data: { user: null }, error: { message: "x" } };
      return { data: { user: { last_sign_in_at: null } }, error: null };
    });

    const r = await get();

    const body = accountsResponseSchema.parse(r.body);
    expect(body.items.map((i) => [i.id, i.lastLoginAt])).toEqual([
      ["t-choi", null],
      ["t-park", "2026-11-03T08:15:00Z"],
      ["t-free", null],
    ]);
    expect(kit.state.auth.getUserById).toHaveBeenCalledTimes(3);
  });

  test("알림톡 발송은 마지막 계정 안내 발송 결과이고 기록이 없으면 null 이다", async () => {
    // 박지훈은 재발급해서 지금 발급 시각(03-02)의 기록이 실패, 그 전 발급(02-25)은 성공이었다.
    const ISSUED: Record<string, string> = {
      "t-park": "2026-03-02T00:30:00+00:00",
      "t-choi": "2026-02-20T00:30:00+00:00",
      "t-free": "2026-10-30T00:30:00+00:00",
    };
    kit.state.rows.teachers = (f) =>
      matchRows(
        TEACHERS.map((t) => ({
          ...t,
          temp_password_issued_at: ISSUED[t.id] ?? null,
        })),
        f,
      );
    const LOGS = [
      {
        dedupe_key: "teacherIssue:t-park:2026-02-25T00:30:00+00:00",
        status: "sent",
      },
      {
        dedupe_key: "teacherIssue:t-choi:2026-02-20T00:30:00+00:00",
        status: "sent",
      },
      {
        dedupe_key: "teacherIssue:t-park:2026-03-02T00:30:00+00:00",
        status: "failed",
      },
      { dedupe_key: "dailyReport:p-free:2026-11-03", status: "failed" },
    ];
    kit.state.rows.alimtalk_send_logs = (f) => matchRows(LOGS, f);

    const r = await get();

    const body = accountsResponseSchema.parse(r.body);
    expect(body.items.map((i) => [i.id, i.sendStatus])).toEqual([
      ["t-choi", "sent"],
      ["t-park", "failed"],
      ["t-free", null],
    ]);
  });

  test("담임은 403 이다", async () => {
    kit.state.actor = { ...kit.state.actor, kind: "homeroom" };

    const r = await get();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "NOT_SCHOOL_ADMIN" });
  });

  test.each([["0"], ["x"], ["1.5"]])(
    "page 가 %s 이면 400 VALIDATION_FAILED 이다",
    async (page) => {
      const r = await get({ page });

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    },
  );

  test("pageSize 는 최대 50 으로 줄인다", async () => {
    const r = await get({ pageSize: "500" });

    expect(accountsResponseSchema.parse(r.body)).toMatchObject({
      page: 1,
      pageCount: 1,
    });
  });
});
