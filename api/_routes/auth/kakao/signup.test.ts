// POST /api/auth/kakao/signup 계약 검증. 카카오 임시 보관으로 한 번에 가입한다. 실패하면 만든 Auth 사용자를 지운다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));
vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (...keys: string[]) => {
    for (const key of keys) if (process.env[key]) return process.env[key];
    return "";
  },
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

const mocks = vi.hoisted(() => ({
  issue: vi.fn(),
  userRpc: vi.fn(),
  userTokens: [] as string[],
  send: vi.fn(),
}));
vi.mock("../../../_lib/auth/kakao/session.js", () => ({
  issueSession: mocks.issue,
}));
vi.mock("../../../_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => {
    mocks.userTokens.push(token);
    return { rpc: mocks.userRpc };
  },
}));
vi.mock("../../../_lib/messaging/alimtalkSend.js", () => ({
  sendAndLog: mocks.send,
}));

import { seal } from "../../../_lib/auth/kakao/cookie.js";

const kakaoAudit = vi.hoisted(() => vi.fn());
vi.mock("../../../_lib/auth/kakao/audit.js", () => ({
  auditKakaoLink: kakaoAudit,
  hashKakaoId: () => "hashed",
}));
beforeEach(() => {
  kakaoAudit.mockClear();
});

import { createRootApp } from "../../../_lib/hono/root.js";
import { signup } from "./signup.js";

const app = createRootApp().route("/api/auth/kakao/signup", signup);

const ENV = {
  KAKAO_REST_API_KEY: "rest-key",
  KAKAO_CLIENT_SECRET: "client-secret",
  KAKAO_ADMIN_KEY: "admin-key",
  KAKAO_SIGNING_SECRET: "s".repeat(44),
  PUBLIC_SITE_URL: "https://www.winning.example",
  SUPABASE_URL: "http://127.0.0.1:54421",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

/** 응답의 Set-Cookie 한 줄(이름으로 찾는다). */
function setCookie(response: Response, name: string): string | undefined {
  return response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${name}=`));
}

const KAKAO_ID = 4012345678;
const PENDING = {
  mode: "signup" as const,
  email: "sky@example.com",
  name: "김하늘",
  phone: "01012345678",
  birthDate: "2008-03-04",
  gender: "female" as const,
  kakaoId: KAKAO_ID,
};
const SESSION = {
  access_token: "at",
  refresh_token: "rt",
  expires_at: 1767225600,
};
const PROFILE = {
  name: "김하늘",
  username: "typed-name",
  phone: "010-9999-0000",
  email: "typed@example.com",
  region: "서울",
  schoolType: "고등학교",
  schoolName: "가나고",
  memberType: "student",
  termsServiceAgreed: true,
  privacyRequiredAgreed: true,
  identityRequiredAgreed: true,
  privacyOptionalAgreed: false,
  marketingAgreed: true,
  adsAgreed: false,
  birthDate: "2008-03-04",
  gender: "female",
};
const STUDENT = {
  name: "김하늘",
  phone: "010-9999-0000",
  birthDate: "2012-03-04",
  gender: "남",
  tenantCode: "SCH001",
  grade: "중1",
  className: "3",
  number: 7,
  guardianConsent: false,
  agreeService: true,
  agreePrivacy: true,
  agreeMarketing: false,
  agreePrivacyAdditional: false,
};
const TENANT = { id: "t-1", name: "가나중학교", org_type: "학교" };

const pendingCookie = (over: Record<string, unknown> = {}) =>
  `__Host-kakao_pending=${seal("pending", { ...PENDING, ...over })}`;

const BASE_HEADERS = {
  "x-forwarded-for": "203.0.113.50",
  "x-time-zone": "Asia/Seoul",
};

async function post(
  body: unknown,
  headers: Record<string, string> = {
    cookie: pendingCookie(),
    ...BASE_HEADERS,
  },
) {
  return app.request("/api/auth/kakao/signup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
const profileBody = (over: Record<string, unknown> = {}) => ({
  kind: "profile",
  profile: { ...PROFILE, ...over },
});
const studentBody = { kind: "school-student", student: STUDENT };

/** 이 테이블의 insert 행. */
const inserted = (table: string) =>
  kit.state.inserts.filter((i) => i.table === table).map((i) => i.row);

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  kit.state.rpc.check_email_signup_state = () => ({
    data: "available",
    error: null,
  });
  kit.state.rows.phone_verifications = () => ({ id: "pv-1" });
  kit.state.auth.createUser.mockImplementation(
    async (args: { email: string }) => {
      kit.state.events.push("auth:createUser");
      return {
        data: {
          user: {
            id: "new-1",
            email: args.email,
            email_confirmed_at: "2026-12-02T00:00:00Z",
          },
        },
        error: null,
      };
    },
  );
  kit.state.rpc.fn_kakao_clear_generated_password = () => {
    kit.state.events.push("clearPassword");
    return { data: true, error: null };
  };
  mocks.issue.mockReset();
  mocks.issue.mockImplementation(async () => {
    kit.state.events.push("issueSession");
    return SESSION;
  });
  mocks.userRpc.mockReset();
  mocks.userRpc.mockResolvedValue({
    data: { ok: true, link_code: "LINK-1" },
    error: null,
  });
  mocks.userTokens.length = 0;
  mocks.send.mockReset();
  mocks.send.mockResolvedValue({ status: "sent", logId: 1 });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("입구 검사", () => {
  test("임시 보관이 없으면 401 KAKAO_PENDING_MISSING", async () => {
    const response = await post(profileBody(), BASE_HEADERS);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_PENDING_MISSING",
    });
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
  });

  test("mode 가 link 면 409 KAKAO_PENDING_MODE_MISMATCH", async () => {
    const response = await post(profileBody(), {
      cookie: pendingCookie({ mode: "link" }),
      ...BASE_HEADERS,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_PENDING_MODE_MISMATCH",
    });
  });

  test("X-Time-Zone 이 없으면 400 TIME_ZONE_REQUIRED", async () => {
    const response = await post(profileBody(), {
      cookie: pendingCookie(),
      "x-forwarded-for": "203.0.113.50",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "TIME_ZONE_REQUIRED" });
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
  });

  test("IP 를 모르면 400 CLIENT_IP_MISSING", async () => {
    const response = await post(profileBody(), {
      cookie: pendingCookie(),
      "x-time-zone": "Asia/Seoul",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "CLIENT_IP_MISSING" });
  });

  test("본문 kind 가 틀리면 400 VALIDATION_FAILED", async () => {
    const response = await post({ kind: "teacher" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("카카오가 이미 연결돼 있으면 409 KAKAO_ALREADY_SIGNED_UP", async () => {
    kit.state.rows.kakao_links = (f) =>
      f.kakao_id === KAKAO_ID ? { user_id: "u9" } : null;
    const response = await post(profileBody());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_ALREADY_SIGNED_UP",
    });
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
    expect(inserted("phone_verifications")).toEqual([]);
  });

  test("그 이메일로 가입이 끝났으면 409 KAKAO_ALREADY_SIGNED_UP", async () => {
    kit.state.rpc.check_email_signup_state = () => ({
      data: "taken",
      error: null,
    });
    const response = await post(profileBody());
    expect(response.status).toBe(409);
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
  });
});

describe("profile", () => {
  test("증명 행, Auth 사용자, 연결 행, 세션, 가입 확정 순서로 만들고 세션과 연결 코드를 준다", async () => {
    const response = await post(profileBody());

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      session: SESSION,
      linkCode: "LINK-1",
      tenantName: null,
    });
    expect(setCookie(response, "__Host-kakao_pending")).toContain("Max-Age=0");

    const [proof] = inserted("phone_verifications");
    expect(proof).toMatchObject({
      phone: "01012345678",
      purpose: "signup",
      code_hash: "kakao",
      request_ip: "203.0.113.50",
    });
    const verifiedAt = Date.parse(String(proof?.verified_at));
    expect(Math.abs(verifiedAt - Date.now())).toBeLessThan(5_000);
    expect(Date.parse(String(proof?.expires_at)) - verifiedAt).toBe(600_000);

    expect(kit.state.auth.createUser).toHaveBeenCalledWith({
      email: "sky@example.com",
      email_confirm: true,
      user_metadata: {
        email: "sky@example.com",
        name: "김하늘",
        full_name: "김하늘",
        member_type: "student",
        role: "user",
        time_zone: "Asia/Seoul",
      },
    });
    expect(inserted("kakao_links")).toEqual([
      { user_id: "new-1", kakao_id: KAKAO_ID },
    ]);
    expect(mocks.issue).toHaveBeenCalledWith(
      expect.anything(),
      "new-1",
      "203.0.113.50",
    );
    expect(mocks.userTokens).toEqual(["at"]);
    expect(kit.state.events.filter((e) => !e.startsWith("rpc:"))).toEqual([
      "insert:phone_verifications",
      "auth:createUser",
      "insert:kakao_links",
      "clearPassword",
      "issueSession",
    ]);
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
  });

  test("이메일과 아이디는 카카오 이메일, 번호는 카카오 번호로 덮고 동의 값은 본문 그대로 넘긴다", async () => {
    await post(profileBody());
    expect(mocks.userRpc).toHaveBeenCalledTimes(1);
    const [name, args] = mocks.userRpc.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(name).toBe("complete_signup_profile");
    expect(args).toMatchObject({
      p_name: "김하늘",
      p_email: "sky@example.com",
      p_username: "sky@example.com",
      p_phone: "01012345678",
      p_member_type: "student",
      p_terms_service_agreed: true,
      p_privacy_required_agreed: true,
      p_identity_required_agreed: true,
      p_privacy_optional_agreed: false,
      p_marketing_agreed: true,
      p_ads_agreed: false,
    });
    // 약관 버전이나 문구는 서버 코드가 넣지 않는다(가입 RPC 가 약관 표에서 기록한다).
    expect(
      Object.keys(args).filter((key) => /version|terms_text/.test(key)),
    ).toEqual([]);
  });

  test("학부모는 증명 목적이 parent_signup", async () => {
    await post(profileBody({ memberType: "parent" }));
    expect(inserted("phone_verifications")[0]).toMatchObject({
      purpose: "parent_signup",
    });
    expect(kit.state.auth.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        user_metadata: expect.objectContaining({ member_type: "parent" }),
      }),
    );
  });

  test("카카오 번호가 없으면 증명 행을 넣지 않고 본문 번호(문자 인증)를 쓴다", async () => {
    await post(profileBody(), {
      cookie: pendingCookie({ phone: null }),
      ...BASE_HEADERS,
    });
    expect(inserted("phone_verifications")).toEqual([]);
    const [, args] = mocks.userRpc.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(args.p_phone).toBe("010-9999-0000");
  });

  test("가입 확정이 거절되면 기존 엔드포인트와 같은 400 이고 Auth 사용자와 증명 행을 지운다", async () => {
    mocks.userRpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "duplicate_phone" },
    });
    const response = await post(profileBody());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_PROFILE_REJECTED",
      detail: "duplicate_phone",
      sqlstate: "P0001",
    });
    expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("new-1");
    expect(kit.state.deletes).toContainEqual({
      table: "phone_verifications",
      filters: { id: "pv-1" },
    });
    expect(kit.state.nullFilters).toContainEqual({
      table: "phone_verifications",
      method: "is",
      args: ["consumed_at", null],
    });
    expect(setCookie(response, "__Host-kakao_pending")).toBeUndefined();
  });

  test("그사이 카카오가 다른 회원에 연결되면 409 이고 Auth 사용자를 지운다", async () => {
    kit.state.insertErrors.kakao_links = {
      code: "23505",
      message:
        'duplicate key value violates unique constraint "kakao_links_kakao_id_key"',
    };
    const response = await post(profileBody());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_ALREADY_SIGNED_UP",
    });
    expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("new-1");
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  test("연결 행을 넣은 뒤 새 회원의 Auth 자동 생성 비밀번호를 비운다", async () => {
    const calls: unknown[] = [];
    const clear = kit.state.rpc.fn_kakao_clear_generated_password;
    kit.state.rpc.fn_kakao_clear_generated_password = (args) => {
      calls.push(args);
      return clear?.(args) ?? {};
    };
    expect((await post(profileBody())).status).toBe(200);
    expect(calls).toEqual([{ p_user_id: "new-1" }]);
  });

  test.each([
    ["오류", { data: null, error: { code: "XX000" } }],
    ["false", { data: false, error: null }],
  ])(
    "비밀번호 비우기가 %s 이면 500 이고 세션 없이 Auth 사용자를 지운다",
    async (_name, result) => {
      kit.state.rpc.fn_kakao_clear_generated_password = () => result;
      const response = await post(profileBody());
      expect(response.status).toBe(500);
      expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("new-1");
      expect(mocks.issue).not.toHaveBeenCalled();
      expect(mocks.userRpc).not.toHaveBeenCalled();
      expect(kakaoAudit).not.toHaveBeenCalled();
      expect(setCookie(response, "__Host-kakao_pending")).toBeUndefined();
    },
  );

  test("세션 발급이 실패하면 500 이고 Auth 사용자를 지운다", async () => {
    mocks.issue.mockRejectedValue(new Error("verifyOtp failed"));
    const response = await post(profileBody());
    expect(response.status).toBe(500);
    expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("new-1");
    expect(mocks.userRpc).not.toHaveBeenCalled();
  });

  test("Auth 사용자를 그사이 같은 이메일로 만들었으면 409 이고 증명 행을 지운다", async () => {
    kit.state.auth.createUser.mockResolvedValue({
      data: { user: null },
      error: { status: 422, code: "email_exists", message: "exists" },
    });
    const response = await post(profileBody());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_ALREADY_SIGNED_UP",
    });
    expect(kit.state.deletes).toContainEqual({
      table: "phone_verifications",
      filters: { id: "pv-1" },
    });
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
  });
});

describe("끝나지 않은 이메일 가입", () => {
  test.each(["resumable_unverified", "resumable_verified"])(
    "%s: 판정 함수가 ok 면 그 Auth 사용자를 지운 뒤 가입한다",
    async (state) => {
      kit.state.rpc.check_email_signup_state = () => ({
        data: state,
        error: null,
      });
      const calls: unknown[] = [];
      kit.state.rpc.fn_kakao_signup_leftover = (args) => {
        calls.push(args);
        return { data: { outcome: "ok", user_id: "old-1" }, error: null };
      };
      const response = await post(profileBody());
      expect(response.status).toBe(200);
      expect(calls).toEqual([{ p_email: "sky@example.com" }]);
      expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("old-1");
      const order = kit.state.events.filter((e) =>
        ["auth:deleteUser", "auth:createUser"].includes(e),
      );
      expect(order).toEqual(["auth:deleteUser", "auth:createUser"]);
    },
  );

  test("관리자 모양 계정(회원 유형 없는 프로필 + admin_members)은 refused: 409 이고 아무것도 지우지 않는다", async () => {
    kit.state.rpc.check_email_signup_state = () => ({
      data: "resumable_verified",
      error: null,
    });
    kit.state.rpc.fn_kakao_signup_leftover = () => ({
      data: { outcome: "refused" },
      error: null,
    });
    const response = await post(profileBody());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_ALREADY_SIGNED_UP",
    });
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
    expect(inserted("phone_verifications")).toEqual([]);
    expect(kit.state.events).not.toContain("rpc:fn_auth_user_id_by_email");
  });

  test("그사이 Auth 사용자가 없어졌으면(none) 지우지 않고 가입한다", async () => {
    kit.state.rpc.check_email_signup_state = () => ({
      data: "resumable_unverified",
      error: null,
    });
    kit.state.rpc.fn_kakao_signup_leftover = () => ({
      data: { outcome: "none" },
      error: null,
    });
    const response = await post(profileBody());
    expect(response.status).toBe(200);
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
  });

  test("판정을 읽지 못하면 500 이고 지우지도 만들지도 않는다", async () => {
    kit.state.rpc.check_email_signup_state = () => ({
      data: "resumable_verified",
      error: null,
    });
    kit.state.rpc.fn_kakao_signup_leftover = () => ({
      data: null,
      error: { code: "XX000" },
    });
    const response = await post(profileBody());
    expect(response.status).toBe(500);
    expect(kit.state.auth.deleteUser).not.toHaveBeenCalled();
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
  });

  test("외래 키 등으로 지우지 못하면 500 이고 가입하지 않는다", async () => {
    kit.state.rpc.check_email_signup_state = () => ({
      data: "resumable_verified",
      error: null,
    });
    kit.state.rpc.fn_kakao_signup_leftover = () => ({
      data: { outcome: "ok", user_id: "old-1" },
      error: null,
    });
    kit.state.auth.deleteUser.mockResolvedValue({
      data: null,
      error: { status: 500, message: "violates foreign key constraint" },
    });
    const response = await post(profileBody());
    expect(response.status).toBe(500);
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
  });
});

describe("school-student", () => {
  beforeEach(() => {
    vi.stubEnv("SITE", "schoolmentor");
    kit.state.rpc.fn_signup_tenant_lookup = () => ({
      data: [TENANT],
      error: null,
    });
    kit.state.rpc.fn_student_signup = () => ({
      data: {
        ok: true,
        id: "new-1",
        under14: false,
        tenant_id: "t-1",
        tenant_name: "가나중학교",
        link_code: "LINK-S",
      },
      error: null,
    });
  });

  test("위닝 배포에서는 404 이고 아무것도 만들지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    const response = await post(studentBody);
    expect(response.status).toBe(404);
    expect(kit.state.auth.createUser).not.toHaveBeenCalled();
    expect(inserted("phone_verifications")).toEqual([]);
  });

  test("새 사용자로 학생 가입 확정을 부르고 세션, 연결 코드, 소속 이름을 준다", async () => {
    const calls: Record<string, unknown>[] = [];
    const ok = kit.state.rpc.fn_student_signup;
    kit.state.rpc.fn_student_signup = (args) => {
      calls.push(args);
      return ok?.(args) ?? {};
    };
    const response = await post(studentBody);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      session: SESSION,
      linkCode: "LINK-S",
      tenantName: "가나중학교",
    });
    expect(inserted("phone_verifications")[0]).toMatchObject({
      purpose: "signup",
    });
    expect(kit.state.auth.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        user_metadata: expect.objectContaining({
          member_type: "student",
          name: "김하늘",
        }),
      }),
    );
    expect(calls[0]).toMatchObject({
      p_user_id: "new-1",
      p_phone: "01012345678",
      p_tenant_id: "t-1",
      p_agree_service: true,
      p_agree_privacy: true,
      p_agree_marketing: false,
      p_agree_privacy_additional: false,
    });
    expect(
      Object.keys(calls[0] ?? {}).filter((key) => /version/.test(key)),
    ).toEqual([]);
  });

  test("학생 가입이 끝나면 연결 감사 로그 한 줄(source signup)", async () => {
    expect((await post(studentBody)).status).toBe(200);
    expect(kakaoAudit).toHaveBeenCalledTimes(1);
    expect(kakaoAudit).toHaveBeenCalledWith({
      event: "link",
      source: "signup",
      userId: "new-1",
      kakaoId: KAKAO_ID,
      outcome: "linked",
    });
  });

  test("학생 가입 확정 오류는 기존 엔드포인트와 같은 코드이고 Auth 사용자를 지운다", async () => {
    kit.state.rpc.fn_student_signup = () => ({
      data: null,
      error: { code: "WC096", message: "phone_taken" },
    });
    const response = await post(studentBody);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "PHONE_TAKEN" });
    expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("new-1");
  });

  test("교사 합성 이메일은 학생 이메일로 받지 않는다(400 VALIDATION, 지운다)", async () => {
    const response = await post(studentBody, {
      cookie: pendingCookie({ email: "x@teacher.schoolmentor.kr" }),
      ...BASE_HEADERS,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION",
      field: "email",
    });
    expect(kit.state.auth.deleteUser).toHaveBeenCalledWith("new-1");
  });
});

test("GET 은 405, Allow: POST", async () => {
  const response = await app.request("/api/auth/kakao/signup");
  expect(response.status).toBe(405);
  expect(response.headers.get("allow")).toBe("POST");
});

describe("연결 감사 로그", () => {
  test("위닝 가입이 끝나면 한 줄(source signup)", async () => {
    expect((await post(profileBody())).status).toBe(200);
    expect(kakaoAudit).toHaveBeenCalledTimes(1);
    expect(kakaoAudit).toHaveBeenCalledWith({
      event: "link",
      source: "signup",
      userId: "new-1",
      kakaoId: KAKAO_ID,
      outcome: "linked",
    });
  });

  test("가입이 실패하면(세션 발급 실패) 남기지 않는다", async () => {
    mocks.issue.mockRejectedValue(new Error("verifyOtp failed"));
    expect((await post(profileBody())).status).toBe(500);
    expect(kakaoAudit).not.toHaveBeenCalled();
  });
});
