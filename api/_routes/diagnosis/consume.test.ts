// POST /api/diagnosis/consume 사이트별 소비.
// 스쿨멘토는 fn_consume_tenant_diagnosis 로 기관 한도에서 세고 같은 응답 코드로 옮긴다. 위닝은 그대로다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { diagnosisConsume } from "#api/_routes/diagnosis/consume.js";

const ATTEMPT = "98af95da-47bf-4cee-8a2e-7d70d07fb1c9";

let db: FakeDb;

const tenantRow = (over: Record<string, unknown> = {}) => ({
  allowed: true,
  deny_reason: null,
  month_used: 1,
  month_limit: 5,
  month_remaining: 4,
  term_used: 1,
  term_limit: null,
  term_remaining: null,
  month_resets_on: "2026-12-01",
  term_resets_on: null,
  ...over,
});

function setup(
  result: unknown,
  row: Record<string, unknown> = tenantRow(),
  winning: unknown = { status: "free_used", charged: false },
) {
  db = createFakeDb({
    rpcs: {
      fn_consume_tenant_diagnosis: () => result,
      fn_tenant_usage_state: () => [row],
      consume_diagnosis_attempt: () => winning,
    },
  });
  const supabase = createFakeSupabase(db);
  Object.assign(supabase.auth, {
    getUser: async () => ({ data: { user: { id: "me" } }, error: null }),
  });
  state.db = supabase;
}

const app = createRootApp().route("/api/diagnosis/consume", diagnosisConsume);

const post = async (
  body: unknown,
  headers: Record<string, string> = {
    authorization: "Bearer t",
    "idempotency-key": ATTEMPT,
  },
  method = "POST",
) => {
  const res = await app.request("/api/diagnosis/consume", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json(), res };
};

const consume = () => post({ attemptId: ATTEMPT });

beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("diagnosis/consume Idempotency-Key", () => {
  test("헤더가 없으면 400 IDEMPOTENCY_KEY_REQUIRED 이고 소진하지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    setup("consumed");
    const res = await post(
      { attemptId: ATTEMPT },
      { authorization: "Bearer t" },
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(db.rpcCalls).toEqual([]);
  });

  test("끝난 키는 저장한 응답을 돌려주고 다시 소진하지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    setup("consumed");
    const stored = {
      status: "charged",
      charged: true,
      quotaRemaining: 2,
      quotaTotal: 5,
      planEndsAt: null,
    };
    db.rpcs.fn_idempotency_claim = () => ({
      state: "done",
      status: 200,
      body: stored,
    });
    const res = await consume();
    expect(res.status).toBe(200);
    expect(res.body).toEqual(stored);
    expect(db.rpcCalls.map((c) => c.name)).toEqual(["fn_idempotency_claim"]);
    expect(db.rpcCalls[0]?.args).toMatchObject({
      p_user: "me",
      p_key: ATTEMPT,
      p_route: "POST /api/diagnosis/consume",
    });
  });
});

describe("diagnosis/consume 위닝", () => {
  test("consume_diagnosis_attempt 만 부르고 기관 함수는 부르지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    setup("consumed");
    const res = await consume();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "free_used", charged: false });
    expect(res.body).not.toHaveProperty("ok");
    expect(db.rpcCalls.map((c) => c.name)).toEqual([
      "consume_diagnosis_attempt",
    ]);
  });
});

describe("diagnosis/consume 스쿨멘토", () => {
  beforeEach(() => vi.stubEnv("SITE", "schoolmentor"));

  test("consumed 는 charged 로 200 이고 남은 횟수를 준다", async () => {
    setup("consumed");
    const res = await consume();
    expect(db.rpcCalls[0]).toEqual({
      name: "fn_consume_tenant_diagnosis",
      args: { p_attempt_id: ATTEMPT, p_profile: "me" },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: "charged",
      charged: true,
      quotaRemaining: 4,
      quotaTotal: 5,
      planEndsAt: "2026-12-01",
    });
  });

  test.each(["already_consumed", "already_recorded"])(
    "%s 는 already_recorded 로 200 이고 다시 세지 않는다",
    async (result) => {
      setup(result);
      const res = await consume();
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        status: "already_recorded",
        charged: false,
      });
    },
  );

  test("attempt_conflict 는 409 ATTEMPT_CONFLICT", async () => {
    setup("attempt_conflict");
    const res = await consume();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "ATTEMPT_CONFLICT" });
  });

  test.each(["month_cap", "term_cap"])(
    "%s 는 409 QUOTA_EXHAUSTED 와 tenantReason",
    async (reason) => {
      setup(reason, tenantRow({ allowed: false, deny_reason: reason }));
      const res = await consume();
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: "QUOTA_EXHAUSTED",
        tenantReason: reason,
      });
    },
  );

  test.each(["catch_all", "disabled"])(
    "%s 는 403 NO_ENTITLEMENT 와 tenantReason",
    async (reason) => {
      setup(reason);
      const res = await consume();
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        code: "NO_ENTITLEMENT",
        tenantReason: reason,
      });
    },
  );

  test.each(["outside_period", "grace"])(
    "%s 는 403 ENTITLEMENT_EXPIRED 와 tenantReason",
    async (reason) => {
      setup(reason);
      const res = await consume();
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        code: "ENTITLEMENT_EXPIRED",
        tenantReason: reason,
      });
    },
  );

  test("모르는 결과는 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup("weird");
    const res = await consume();
    expect(res.status).toBe(500);
  });
});

describe("diagnosis/consume 요청 검사", () => {
  test("토큰이 없으면 401 problem", async () => {
    setup("consumed");
    const res = await post({ attemptId: ATTEMPT }, {});
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    setup("consumed");
    const res = await post(undefined, { authorization: "Bearer t" }, "GET");
    expect(res.status).toBe(405);
    expect(res.res.headers.get("allow")).toBe("POST");
  });

  test.each([
    ["attemptId 없음", {}],
    ["uuid 가 아님", { attemptId: "nope" }],
    ["공백뿐", { attemptId: "   " }],
  ])(
    "%s 는 400 INVALID_ATTEMPT_ID 이고 RPC 를 부르지 않는다",
    async (_name, body) => {
      setup("consumed");
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: "INVALID_ATTEMPT_ID",
        detail: "attemptId가 올바르지 않습니다.",
      });
      expect(db.rpcCalls).toEqual([]);
    },
  );

  test("앞뒤 공백이 있는 uuid 는 다듬어 쓴다", async () => {
    vi.stubEnv("SITE", "winning");
    setup("consumed");
    const res = await post({ attemptId: ` ${ATTEMPT} ` });
    expect(res.status).toBe(200);
    expect(db.rpcCalls[0]?.args).toMatchObject({ p_attempt_id: ATTEMPT });
  });

  test("응답은 no-store 다", async () => {
    vi.stubEnv("SITE", "winning");
    setup("consumed");
    const res = await consume();
    expect(res.res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("diagnosis/consume 위닝 RPC 상태", () => {
  beforeEach(() => vi.stubEnv("SITE", "winning"));

  test("charged 는 200 이고 남은 횟수를 준다", async () => {
    setup(null, tenantRow(), {
      status: "charged",
      charged: true,
      quota_remaining: 2,
      quota_total: 3,
      plan_ends_at: "2026-12-31T00:00:00Z",
    });
    const res = await consume();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: "charged",
      charged: true,
      quotaRemaining: 2,
      quotaTotal: 3,
      planEndsAt: "2026-12-31T00:00:00Z",
    });
  });

  test("already_recorded 는 다시 세지 않는다", async () => {
    setup(null, tenantRow(), { status: "already_recorded", charged: true });
    const res = await consume();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: "already_recorded",
      charged: false,
    });
  });

  test("no_entitlement 는 403 NO_ENTITLEMENT", async () => {
    setup(null, tenantRow(), { status: "no_entitlement" });
    const res = await consume();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: "NO_ENTITLEMENT",
      detail: "유료 이용권을 결제하신 뒤 이용할 수 있습니다.",
    });
  });

  test("entitlement_expired 는 403 이고 planEndsAt 을 준다", async () => {
    setup(null, tenantRow(), {
      status: "entitlement_expired",
      plan_ends_at: "2026-11-01",
    });
    const res = await consume();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: "ENTITLEMENT_EXPIRED",
      planEndsAt: "2026-11-01",
    });
  });

  test("quota_exhausted 는 409 이고 회차 필드를 준다", async () => {
    setup(null, tenantRow(), {
      status: "quota_exhausted",
      quota_remaining: 0,
      quota_total: 3,
    });
    const res = await consume();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "QUOTA_EXHAUSTED",
      quotaRemaining: 0,
      quotaTotal: 3,
      planEndsAt: null,
    });
  });

  test("attempt_conflict 는 409 ATTEMPT_CONFLICT", async () => {
    setup(null, tenantRow(), { status: "attempt_conflict" });
    const res = await consume();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "ATTEMPT_CONFLICT" });
  });

  test("RPC 오류와 모르는 상태는 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup(null, tenantRow(), { status: "weird" });
    expect((await consume()).status).toBe(500);
    setup(null);
    (state.db as { rpc: unknown }).rpc = async () => ({
      data: null,
      error: { message: "boom" },
    });
    const failed = await consume();
    expect(failed.status).toBe(500);
    expect(failed.body).toMatchObject({
      detail: "학습진단 제출 처리에 실패했습니다.",
    });
  });
});
