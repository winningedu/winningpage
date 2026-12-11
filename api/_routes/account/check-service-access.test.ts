// POST /api/check-service-access 의 사이트별 응답.
// 위닝은 기존 5필드 그대로, 스쿨멘토는 기관 상태로 판정하고 tenantReason 과 limitKind 를 더한다.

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
import { checkServiceAccess } from "#api/_routes/account/check-service-access.js";

let db: FakeDb;

const tenantRow = (over: Record<string, unknown> = {}) => ({
  allowed: true,
  deny_reason: null,
  month_used: 0,
  month_limit: null,
  month_remaining: null,
  term_used: 0,
  term_limit: null,
  term_remaining: null,
  month_resets_on: "2026-12-01",
  term_resets_on: null,
  ...over,
});

function setup(row: Record<string, unknown> = tenantRow()) {
  db = createFakeDb({
    rpcs: {
      fn_tenant_usage_state: () => [row],
      fn_program_access_state: () => [
        {
          allowed: true,
          program_key: "growth",
          reason: null,
          expires_at: null,
        },
      ],
    },
  });
  const supabase = createFakeSupabase(db);
  // 위닝 경로의 findProgramAccessRow 가 .in 을 쓴다(testkit 에 없어 여기서만 덧붙인다).
  const baseFrom = supabase.from;
  supabase.from = (table: string) =>
    Object.assign(baseFrom(table), { in: () => baseFrom(table) });
  Object.assign(supabase.auth, {
    getUser: async () => ({ data: { user: { id: "me" } }, error: null }),
  });
  state.db = supabase;
}

const app = createRootApp().route(
  "/api/check-service-access",
  checkServiceAccess,
);

const post = async (
  body: unknown,
  headers: Record<string, string> = { authorization: "Bearer t" },
) => {
  const res = await app.request("/api/check-service-access", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), res };
};

const check = (service_key = "growth") => post({ service_key });

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("check-service-access 위닝", () => {
  test("응답 키는 기존 5개 그대로이고 기관 상태를 읽지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    setup();
    const res = await check();
    expect(Object.keys(res.body as object).sort()).toEqual([
      "allowed",
      "planEndsAt",
      "planLabel",
      "quotaRemaining",
      "quotaTotal",
    ]);
    expect(db.rpcCalls.map((c) => c.name)).not.toContain(
      "fn_tenant_usage_state",
    );
  });
});

describe("check-service-access 입력과 인증", () => {
  beforeEach(() => {
    vi.stubEnv("SITE", "winning");
    setup();
  });

  test("알 수 없는 service_key 는 토큰이 없어도 401 이 아니라 400 이다(검사 순서)", async () => {
    const res = await post({ service_key: "nope" }, {});
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      detail: "알 수 없는 서비스입니다.",
      code: "UNKNOWN_SERVICE",
    });
  });

  test("service_key 가 문자열이 아니면 요청 형식 400 이고 문구는 errors 에 담긴다", async () => {
    const res = await post({});
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "service_key", message: "알 수 없는 서비스입니다." }],
    });
  });

  test("토큰이 없으면 401 UNAUTHENTICATED 이다", async () => {
    const res = await post({ service_key: "growth" }, {});
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      detail: "로그인이 필요합니다.",
      code: "UNAUTHENTICATED",
    });
  });

  test("POST 가 아니면 405 이다", async () => {
    const res = await app.request("/api/check-service-access");
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  test("판정 응답에는 ok 필드가 없다", async () => {
    const res = await check();
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("ok");
    expect(res.body).toMatchObject({ allowed: true });
  });
});

describe("check-service-access 스쿨멘토", () => {
  beforeEach(() => vi.stubEnv("SITE", "schoolmentor"));

  test("기관 상태를 읽지 못하면 막힘이 아니라 500 으로 답한다(열지는 않는다)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup();
    db.rpcs.fn_tenant_usage_state = () => {
      throw new Error("boom");
    };
    const res = await check();
    expect(res.status).toBe(500);
    expect(res.body).not.toMatchObject({ allowed: true });
    expect(res.body).not.toHaveProperty("tenantReason");
    expect(res.body).toMatchObject({
      detail: "이용권 확인 중 오류가 발생했습니다.",
      code: "INTERNAL_ERROR",
    });
  });

  test("허용이고 한도가 없으면 무제한과 null 사유", async () => {
    setup();
    const res = await check();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      allowed: true,
      quotaRemaining: null,
      quotaTotal: null,
      planEndsAt: null,
      planLabel: null,
      tenantReason: null,
      limitKind: null,
    });
  });

  test.each(["catch_all", "disabled", "outside_period", "grace"])(
    "%s 는 allowed false 와 같은 tenantReason",
    async (reason) => {
      setup(tenantRow({ allowed: false, deny_reason: reason }));
      const res = await check();
      expect(res.body).toMatchObject({ allowed: false, tenantReason: reason });
    },
  );

  test("월 한도 소진은 allowed true 이고 tenantReason month_cap, limitKind month, 초기화일을 준다", async () => {
    setup(
      tenantRow({
        allowed: false,
        deny_reason: "month_cap",
        month_limit: 3,
        month_remaining: 0,
        month_used: 3,
      }),
    );
    const res = await check();
    expect(res.body).toMatchObject({
      allowed: true,
      quotaRemaining: 0,
      quotaTotal: 3,
      planEndsAt: "2026-12-01",
      tenantReason: "month_cap",
      limitKind: "month",
    });
  });

  test("학기 한도 소진은 limitKind term", async () => {
    setup(
      tenantRow({
        allowed: false,
        deny_reason: "term_cap",
        term_limit: 10,
        term_remaining: 0,
        term_used: 10,
        term_resets_on: "2027-03-01",
      }),
    );
    const res = await check();
    expect(res.body).toMatchObject({
      allowed: true,
      quotaRemaining: 0,
      planEndsAt: "2027-03-01",
      tenantReason: "term_cap",
      limitKind: "term",
    });
  });

  test("목표관리는 program_key target 으로 읽는다", async () => {
    setup();
    await check("goal");
    expect(db.rpcCalls[0]).toEqual({
      name: "fn_tenant_usage_state",
      args: { p_profile: "me", p_program_key: "target" },
    });
  });
});
