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

function setup(profile: Record<string, unknown> | null) {
  db = createFakeDb({
    tables: { profiles: profile ? [profile] : [] },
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
};

beforeEach(() => {
  state.sends = [];
  process.env.SITE = "winning";
  setup(PARENT);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.SITE;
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
