// POST /api/premium/consult-request: 재등록 상담 요청(COM-009). 쓰기는 fn_premium_request_consult 하나다.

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

import { userFactory } from "#api/_lib/hono/factory.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { user } from "#api/_lib/hono/user.js";
import { premiumMember } from "#api/_lib/premium/access.js";
import { premium } from "#api/_routes/premium/app.js";

// 새 프리미엄 전용 경로가 기본으로 다는 문을 보는 시험용 경로.
const memberOnly = userFactory
  .createApp()
  .get(
    "/",
    user({ unhandledMessage: "실패", logLabel: "[test]" }),
    premiumMember(),
    (c) => c.json({ ok: true }),
  );

const app = createRootApp()
  .route("/api/premium", premium)
  .route("/api/member-only", memberOnly);

let db: FakeDb;
let writes: Record<string, unknown>[];
let failAfterWrite = false;

function seed() {
  writes = [];
  failAfterWrite = false;
  const keys = new Map<string, { status?: unknown; body?: unknown }>();
  const id = (a: Record<string, unknown>) => `${a.p_user}|${a.p_key}`;
  db = createFakeDb({
    tables: {
      profiles: [
        { id: "student-1", member_type: "student", tenant_id: "premium-1" },
        { id: "outsider", member_type: "student", tenant_id: null },
        { id: "parent-1", member_type: "parent", tenant_id: null },
      ],
      premium_designations: [
        {
          student_id: "student-1",
          contract_parent_id: "parent-1",
          tenant_id: "premium-1",
          start_date: "2026-01-02",
          time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
          released_at: null,
        },
      ],
      parent_child_links: [
        { parent_id: "parent-1", student_id: "student-1", status: "approved" },
      ],
    },
    rpcs: {
      fn_premium_in_period: () => false,
      fn_local_date: () => "2026-07-01",
      fn_premium_request_consult: (args) => {
        writes.push(args);
        if (failAfterWrite) throw { message: "connection lost" };
        return [{ request_id: writes.length, notification_ids: [] }];
      },
      fn_idempotency_claim: (args) => {
        const row = keys.get(id(args));
        if (!row) {
          keys.set(id(args), {});
          return { state: "claimed" };
        }
        return { state: "done", status: row.status, body: row.body };
      },
      fn_idempotency_complete: (args) => {
        keys.set(id(args), { status: args.p_status, body: args.p_body });
      },
      fn_idempotency_release: (args) => {
        keys.delete(id(args));
      },
    },
  });
  state.db = createFakeSupabase(db);
}

async function request(userId: string, key = "k-1") {
  state.userId = userId;
  const res = await app.request("/api/premium/consult-request", {
    method: "POST",
    headers: { "idempotency-key": key },
  });
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  seed();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/premium/consult-request", () => {
  test("COM-009 종료 뒤의 학생은 요청한 학생 본인의 상담 요청을 남긴다", async () => {
    expect(await request("student-1")).toEqual({
      status: 201,
      body: { requestId: 1 },
    });
    expect(writes).toEqual([
      { p_student: "student-1", p_service: "재등록 상담", p_message: "" },
    ]);
  });

  test("COM-009 응답을 못 받고 같은 키로 다시 보내도 요청은 하나다", async () => {
    await request("student-1");
    expect(await request("student-1")).toEqual({
      status: 201,
      body: { requestId: 1 },
    });
    expect(writes).toHaveLength(1);
  });

  test("COM-009 쓰기가 끝났는지 모르는 실패 뒤에 같은 키로 다시 보내도 다시 쓰지 않는다", async () => {
    failAfterWrite = true;
    expect((await request("student-1")).status).toBe(500);
    failAfterWrite = false;
    expect((await request("student-1")).status).toBe(500);
    expect(writes).toHaveLength(1);
  });

  test("COM-009 학부모와 지정된 적 없는 학생은 403 이고 쓰지 않는다", async () => {
    expect((await request("parent-1")).status).toBe(403);
    expect(await request("outsider", "k-2")).toMatchObject({
      status: 403,
      body: { code: "PREMIUM_NOT_MEMBER" },
    });
    expect(writes).toEqual([]);
  });

  test("COM-002 시작 전의 학생은 403 이고 쓰지 않는다", async () => {
    db.rpcs.fn_local_date = () => "2026-01-01";
    expect(await request("student-1")).toMatchObject({
      status: 403,
      body: { code: "PREMIUM_NOT_STARTED" },
    });
    expect(writes).toEqual([]);
  });

  test("DB 가 거절하면(WC190) 409 이고 같은 키로 다시 시도할 수 있다", async () => {
    const write = db.rpcs.fn_premium_request_consult as () => unknown;
    db.rpcs.fn_premium_request_consult = () => {
      throw { code: "WC190", message: "premium_phone_missing" };
    };
    expect(await request("student-1")).toMatchObject({
      status: 409,
      body: { code: "PREMIUM_CONSULT_REJECTED" },
    });
    db.rpcs.fn_premium_request_consult = write;
    expect((await request("student-1")).status).toBe(201);
  });

  test("COM-009 종료 뒤의 학생은 다른 프리미엄 전용 경로에서는 403 이다", async () => {
    state.userId = "student-1";
    const res = await app.request("/api/member-only");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "PREMIUM_ENDED" });
  });
});
