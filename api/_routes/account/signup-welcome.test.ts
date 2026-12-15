// POST /api/signup-welcome: 사이트 게이트, 인증, 학부모만, 발급과 발송.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({
  db: null as unknown,
  sends: [] as Record<string, unknown>[],
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

vi.mock("#api/_lib/messaging/alimtalkSend.js", () => ({
  sendAndLog: async (args: Record<string, unknown>) => {
    state.sends.push(args);
    return { status: "sent" };
  },
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { signupWelcome } from "#api/_routes/account/signup-welcome.js";

const app = createRootApp().route("/api/signup-welcome", signupWelcome);

const call = async (headers: Record<string, string> = {}, method = "POST") => {
  const response = await app.request("/api/signup-welcome", {
    method,
    headers,
  });
  return { status: response.status, body: await response.json() };
};
const authed = { authorization: "Bearer good-token" };

let db: FakeDb;

const LEGACY_SIGNUP = {
  grant_on_signup: true,
  discount_type: "amount",
  discount_amount: 2000,
  valid_days: null,
  no_expiry: false,
};

function grant(
  over: Record<string, unknown> = {},
  coupon: Record<string, unknown> = {},
) {
  return {
    user_id: "u-1",
    revoked_at: null,
    valid_until: "2027-06-10",
    coupons: { ...LEGACY_SIGNUP, ...coupon },
    ...over,
  };
}

function setup(profile: Record<string, unknown> | null) {
  db = createFakeDb({
    tables: {
      profiles: profile ? [profile] : [],
      coupon_grants: [grant()],
    },
    rpcs: { fn_grant_signup_coupons_for_user: () => 2 },
  });
  const supabase = createFakeSupabase(db);
  Object.assign(supabase.auth, {
    getUser: async (token: string) =>
      token === "good-token"
        ? { data: { user: { id: "u-1" } }, error: null }
        : { data: { user: null }, error: { message: "bad" } },
  });
  state.db = supabase;
}

const PARENT = {
  id: "u-1",
  name: "김학부모",
  phone: "01012345678",
  member_type: "parent",
  time_zone: "Pacific/Kiritimati",
};

beforeEach(() => {
  state.sends = [];
  process.env.SITE = "winning";
  setup(PARENT);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T11:00:00Z") });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.SITE;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /api/signup-welcome", () => {
  test("스쿨멘토에서는 토큰 없이도 200 skipped 이고 쿠폰 발급과 알림톡을 부르지 않는다", async () => {
    process.env.SITE = "schoolmentor";
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ skipped: true, reason: "schoolmentor" });
    expect(db.rpcCalls).toEqual([]);
    expect(state.sends).toEqual([]);
  });

  test("토큰이 없으면 401 not_authenticated", async () => {
    const r = await call();
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      code: "not_authenticated",
      detail: "로그인이 필요합니다.",
    });
  });

  test("토큰이 잘못되면 401 not_authenticated 이고 만료 문구를 준다", async () => {
    const r = await call({ authorization: "Bearer bad" });
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      code: "not_authenticated",
      detail: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
    });
    expect(db.rpcCalls).toEqual([]);
  });

  test("POST 가 아니면 405 이다", async () => {
    const r = await call(authed, "GET");
    expect(r.status).toBe(405);
  });

  test("프로필이 없으면 200 skipped no_profile", async () => {
    setup(null);
    const r = await call(authed);
    expect(r.body).toEqual({ skipped: true, reason: "no_profile" });
    expect(db.rpcCalls).toEqual([]);
  });

  test("학생이면 200 skipped not_parent 이고 발급과 발송을 하지 않는다", async () => {
    setup({ ...PARENT, member_type: "student" });
    const r = await call(authed);
    expect(r.body).toEqual({ skipped: true, reason: "not_parent" });
    expect(db.rpcCalls).toEqual([]);
    expect(state.sends).toEqual([]);
  });

  test("학부모면 쿠폰을 발급하고 알림톡을 보낸 뒤 결과를 돌려준다", async () => {
    const r = await call(authed);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ skipped: false, send: "sent", grantedCount: 2 });
    expect(db.rpcCalls).toEqual([
      { name: "fn_grant_signup_coupons_for_user", args: { p_user_id: "u-1" } },
    ]);
    expect(state.sends[0]).toMatchObject({
      templateKey: "signupCoupon",
      profileId: "u-1",
      dedupeKey: "signupCoupon:u-1",
      meta: { grantedCount: 2 },
      variables: { 고객명: "김학부모" },
    });
  });

  test.each([
    ["가입 쿠폰 발급분이 없음", []],
    ["회수됨", [grant({ revoked_at: "2026-12-01T00:00:00Z" })]],
    ["사용 기한이 지남", [grant({ valid_until: "2026-12-12" })]],
    ["다른 사람의 발급분", [grant({ user_id: "u-2" })]],
    ["가입 쿠폰이 아님", [grant({}, { grant_on_signup: false })]],
    [
      "정률 할인",
      [grant({}, { discount_type: "rate", discount_amount: null })],
    ],
    ["금액이 2,000원이 아님", [grant({}, { discount_amount: 3000 })]],
    ["기한이 일수 설정", [grant({}, { valid_days: 30 })]],
    ["기한 제한 없음", [grant({ valid_until: null }, { no_expiry: true })]],
  ])("%s 이면 알림톡을 보내지 않는다 (CPN-03#7.9)", async (_l, grants) => {
    db.tables.coupon_grants = grants;
    const r = await call(authed);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      skipped: true,
      reason: "no_coupon",
      grantedCount: 2,
    });
    expect(state.sends).toEqual([]);
  });

  test("이번에 새로 발급한 수가 0이어도 조건에 맞는 발급분이 있으면 보낸다 (CPN-03#7.9)", async () => {
    db.rpcs.fn_grant_signup_coupons_for_user = () => 0;
    const r = await call(authed);
    expect(r.body).toEqual({ skipped: false, send: "sent", grantedCount: 0 });
    expect(state.sends).toHaveLength(1);
  });

  test("발급분 조회가 실패하면 보내지 않고 200 grant_lookup_failed (CPN-03#7.9)", async () => {
    const supabase = state.db as { from: (table: string) => unknown };
    const from = supabase.from.bind(supabase);
    const failed = Promise.resolve({ data: null, error: { code: "XX000" } });
    const chain = Object.assign(failed, {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
    });
    supabase.from = (table) =>
      table === "coupon_grants" ? chain : from(table);
    const r = await call(authed);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      skipped: true,
      reason: "grant_lookup_failed",
    });
    expect(state.sends).toEqual([]);
  });

  test("발급이 실패해도 발송은 시도하고 grantedCount 는 null 이다", async () => {
    db.rpcs.fn_grant_signup_coupons_for_user = () => {
      throw new Error("rpc down");
    };
    const r = await call(authed);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      skipped: false,
      send: "sent",
      grantedCount: null,
    });
    expect(state.sends[0]).toMatchObject({ meta: { grantedCount: null } });
  });
});
