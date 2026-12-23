// POST /api/signup/complete-profile: complete_signup_profile 을 호출자 토큰의 클라이언트로 부른다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({
  admin: null as unknown,
  rpcCalls: [] as { token: string; name: string; args: unknown }[],
  /** "auth:메타데이터 기록" 과 "rpc:이름" 의 호출 순서. */
  events: [] as string[],
  metadata: [] as { id: string; attrs: unknown }[],
  metadataError: null as { message: string } | null,
  rpcResult: { data: null, error: null } as {
    data: unknown;
    error: { message: string; code: string } | null;
  },
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.admin,
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => ({
    rpc: async (name: string, args: unknown) => {
      state.events.push(`rpc:${name}`);
      state.rpcCalls.push({ token, name, args });
      return state.rpcResult;
    },
  }),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { completeProfile } from "#api/_routes/signup/complete-profile.js";

const app = createRootApp().route(
  "/api/signup/complete-profile",
  completeProfile,
);

const BODY = {
  name: "홍길동",
  username: "a@example.com",
  phone: "01012345678",
  email: "a@example.com",
  region: "서울",
  schoolType: "고등학교",
  schoolName: "가나고",
  memberType: "student",
  termsServiceAgreed: true,
  privacyRequiredAgreed: true,
  identityRequiredAgreed: true,
  privacyOptionalAgreed: false,
  marketingAgreed: false,
  adsAgreed: false,
};

const post = async (
  body: unknown,
  headers: Record<string, string> = {
    authorization: "Bearer good-token",
    "x-time-zone": "America/New_York",
  },
) => {
  const response = await app.request("/api/signup/complete-profile", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

beforeEach(() => {
  state.rpcCalls = [];
  state.events = [];
  state.metadata = [];
  state.metadataError = null;
  state.rpcResult = { data: { ok: true, link_code: "LINK1" }, error: null };
  const supabase = createFakeSupabase(createFakeDb());
  Object.assign(supabase.auth, {
    getUser: async (token: string) =>
      token === "good-token"
        ? { data: { user: { id: "me" } }, error: null }
        : { data: { user: null }, error: { message: "bad" } },
    admin: {
      updateUserById: async (id: string, attrs: unknown) => {
        state.events.push("auth:updateUserById");
        state.metadata.push({ id, attrs });
        return { error: state.metadataError };
      },
    },
  });
  state.admin = supabase;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/signup/complete-profile", () => {
  test("토큰이 없으면 401 이고 RPC 를 부르지 않는다", async () => {
    const r = await post(BODY, {});
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(state.rpcCalls).toEqual([]);
  });

  test("X-Time-Zone 이 없으면 400 TIME_ZONE_REQUIRED 이고 아무것도 쓰지 않는다 (CPN-03#3.7)", async () => {
    const r = await post(BODY, { authorization: "Bearer good-token" });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "TIME_ZONE_REQUIRED" });
    expect(state.events).toEqual([]);
  });

  test("RPC 전에 브라우저 시간대를 Auth 메타데이터에 적는다 (CPN-03#3.7)", async () => {
    await post(BODY);
    expect(state.metadata).toEqual([
      { id: "me", attrs: { user_metadata: { time_zone: "America/New_York" } } },
    ]);
    expect(state.events).toEqual([
      "auth:updateUserById",
      "rpc:complete_signup_profile",
    ]);
  });

  test("시간대를 적지 못하면 500 이고 RPC 를 부르지 않는다 (CPN-03#3.7)", async () => {
    state.metadataError = { message: "auth down" };
    const r = await post(BODY);
    expect(r.status).toBe(500);
    expect(state.rpcCalls).toEqual([]);
  });

  test("호출자 토큰의 클라이언트로 RPC 를 부르고 빠진 선택 칸은 보내지 않는다", async () => {
    const r = await post(BODY);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ linkCode: "LINK1" });
    expect(state.rpcCalls).toHaveLength(1);
    const call = state.rpcCalls[0];
    expect(call).toMatchObject({
      token: "good-token",
      name: "complete_signup_profile",
    });
    expect(call?.args).toEqual({
      p_name: "홍길동",
      p_username: "a@example.com",
      p_phone: "01012345678",
      p_email: "a@example.com",
      p_region: "서울",
      p_school_type: "고등학교",
      p_school_name: "가나고",
      p_member_type: "student",
      p_terms_service_agreed: true,
      p_privacy_required_agreed: true,
      p_identity_required_agreed: true,
      p_privacy_optional_agreed: false,
      p_marketing_agreed: false,
      p_ads_agreed: false,
    });
  });

  test("선택 칸을 주면 그대로 RPC 인자로 넘긴다(학부모 빈 칸 포함)", async () => {
    await post({
      ...BODY,
      region: "",
      schoolType: "",
      schoolName: "",
      guardianPhone: "01099990000",
      guardianConsent: false,
      identityRequestId: "req-1",
      birthDate: "2012-03-04",
      gender: "남",
      orgCode: "ABCD1234",
    });
    expect(state.rpcCalls[0]?.args).toMatchObject({
      p_region: "",
      p_school_type: "",
      p_school_name: "",
      p_guardian_phone: "01099990000",
      p_guardian_consent: false,
      p_identity_request_id: "req-1",
      p_birth_date: "2012-03-04",
      p_gender: "남",
      p_org_code: "ABCD1234",
    });
  });

  test("RPC 가 거절하면 400 SIGNUP_PROFILE_REJECTED 이고 detail 에 raise 한 문구를 싣는다", async () => {
    state.rpcResult = {
      data: null,
      error: { message: "duplicate_email", code: "P0001" },
    };
    const r = await post(BODY);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "SIGNUP_PROFILE_REJECTED",
      detail: "duplicate_email",
      sqlstate: "P0001",
    });
  });

  test("RPC 결과에 ok 가 없으면 500 SIGNUP_PROFILE_RESULT_UNREADABLE", async () => {
    state.rpcResult = { data: { ok: false }, error: null };
    const r = await post(BODY);
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "SIGNUP_PROFILE_RESULT_UNREADABLE" });
  });

  test("RPC 결과에 link_code 가 없으면 linkCode 는 null 이다", async () => {
    state.rpcResult = { data: { ok: true }, error: null };
    const r = await post(BODY);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ linkCode: null });
  });

  test("본문 형식이 틀리면 400 VALIDATION_FAILED 이고 RPC 를 부르지 않는다", async () => {
    const r = await post({ ...BODY, termsServiceAgreed: "yes" });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(state.rpcCalls).toEqual([]);
  });
});
