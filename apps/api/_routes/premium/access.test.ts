// GET /api/premium/access: 요청한 사람이 프리미엄 사이트를 지금 쓸 수 있는지(COM-002, COM-009).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ userId: "", db: null as unknown }));

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({
    userId: state.userId,
    user: { id: state.userId },
    token: "t",
  }),
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { premium } from "#api/_routes/premium/app.js";

const app = createRootApp().route("/api/premium", premium);

let db: FakeDb;

function seed() {
  db = createFakeDb({
    tables: {
      profiles: [
        { id: "student-1", member_type: "student", tenant_id: "premium-1" },
        { id: "outsider", member_type: "student", tenant_id: null },
      ],
      premium_designations: [
        {
          student_id: "student-1",
          tenant_id: "premium-1",
          start_date: "2026-01-02",
          time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
          released_at: null,
        },
      ],
    },
    rpcs: { fn_premium_in_period: () => true },
  });
  state.db = createFakeSupabase(db);
}

async function access(userId: string) {
  state.userId = userId;
  const res = await app.request("/api/premium/access");
  return { status: res.status, body: await res.json() };
}

beforeEach(seed);

describe("학부모의 판정", () => {
  beforeEach(() => {
    db.tables.profiles?.push(
      { id: "parent-1", member_type: "parent", tenant_id: null },
      { id: "parent-2", member_type: "parent", tenant_id: null },
    );
    db.tables.premium_designations = db.tables.premium_designations?.map(
      (row) => ({ ...row, contract_parent_id: "parent-1" }),
    ) as never;
    db.tables.parent_child_links = [
      { parent_id: "parent-1", student_id: "student-1", status: "approved" },
      { parent_id: "parent-2", student_id: "student-1", status: "approved" },
    ];
  });

  test("COM-002 계약 학부모는 자녀의 판정을 따른다", async () => {
    expect((await access("parent-1")).body).toMatchObject({
      status: "member",
    });
  });

  test("COM-002 계약 학부모가 아닌 연결 학부모는 회원이 아니다", async () => {
    expect((await access("parent-2")).body).toMatchObject({
      status: "not_member",
    });
  });

  test("COM-002 연결이 끊긴 계약 학부모는 회원이 아니다", async () => {
    db.tables.parent_child_links = [
      { parent_id: "parent-1", student_id: "student-1", status: "revoked" },
    ];
    expect((await access("parent-1")).body).toMatchObject({
      status: "not_member",
    });
  });

  test("COM-009 자녀의 기간이 끝난 계약 학부모는 종료 안내만 받고 상담을 요청하지 못한다", async () => {
    db.rpcs.fn_premium_in_period = () => false;
    db.rpcs.fn_local_date = () => "2026-07-01";
    expect((await access("parent-1")).body).toEqual({
      status: "ended",
      startDate: null,
      canRequestConsult: false,
    });
  });
});

describe("선생님과 읽기 실패", () => {
  beforeEach(() => {
    db.tables.tenants = [
      { id: "premium-1", product_kind: "프리미엄" },
      { id: "school-1", product_kind: "일반" },
    ];
    db.tables.profiles?.push(
      { id: "consultant", member_type: "teacher", tenant_id: "premium-1" },
      { id: "other-teacher", member_type: "teacher", tenant_id: "school-1" },
    );
  });

  test("COM-002 프리미엄 기관의 선생님과 학교 관리자는 콘솔로 보낸다", async () => {
    expect((await access("consultant")).body).toMatchObject({
      status: "console",
    });
  });

  test("COM-002 다른 기관 선생님은 회원이 아니다", async () => {
    expect((await access("other-teacher")).body).toMatchObject({
      status: "not_member",
    });
  });

  test("COM-002 이용 기간 읽기에 실패하면 5xx 이고 통과시키지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.rpcs.fn_premium_in_period = () => {
      throw { message: "down" };
    };
    const r = await access("student-1");
    expect(r.status).toBe(500);
    expect(r.body).not.toHaveProperty("status", "member");
  });
});

describe("학생의 판정", () => {
  test("COM-002 지정되지 않은 학생은 회원이 아니다", async () => {
    expect((await access("outsider")).body).toMatchObject({
      status: "not_member",
    });
  });

  test("COM-002 열린 지정이 있고 이용 기간 안이며 소속이 그 기관이면 회원이다", async () => {
    expect(await access("student-1")).toMatchObject({
      status: 200,
      body: { status: "member" },
    });
    expect(db.rpcCalls).toContainEqual({
      name: "fn_premium_in_period",
      args: { p_student: "student-1" },
    });
  });

  test("COM-002 시작일 전이면 시작일을 담아 시작 전이라 답한다", async () => {
    db.rpcs.fn_premium_in_period = () => false;
    db.rpcs.fn_local_date = () => "2026-01-01";
    expect((await access("student-1")).body).toEqual({
      status: "not_started",
      startDate: "2026-01-02",
      canRequestConsult: false,
    });
    expect(db.rpcCalls).toContainEqual({
      name: "fn_local_date",
      args: { p_ts: expect.any(String), p_tz: "Europe/Paris" }, // tz-literal-ok: 지정 기록의 시간대 값
    });
  });

  test("COM-009 종료일 뒤의 학생은 종료로 답하고 재등록 상담을 요청할 수 있다", async () => {
    db.rpcs.fn_premium_in_period = () => false;
    db.rpcs.fn_local_date = () => "2026-07-01";
    expect((await access("student-1")).body).toEqual({
      status: "ended",
      startDate: null,
      canRequestConsult: true,
    });
  });

  test("COM-002 지금 소속이 지정의 기관이 아니면 회원이 아니다", async () => {
    db.tables.profiles = [
      { id: "student-1", member_type: "student", tenant_id: "school-9" },
    ];
    expect((await access("student-1")).body).toMatchObject({
      status: "not_member",
    });
  });
});
