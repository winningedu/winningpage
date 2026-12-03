// POST /api/auth/kakao/link-login 계약 검증. 카카오 이메일로 가입된 회원이 비밀번호를 한 번 넣어 연결한다. 잠금과 문구는 /api/auth/login 과 같다.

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

const mocks = vi.hoisted(() => ({ signIn: vi.fn(), notify: vi.fn() }));
vi.mock("../../../_lib/auth/login.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../_lib/auth/login.js")>()),
  createLoginAuthClient: () => ({ auth: { signInWithPassword: mocks.signIn } }),
}));
vi.mock("../../../_lib/auth/kakao/notify.js", () => ({
  notifyKakaoLink: mocks.notify,
}));

import { seal } from "../../../_lib/auth/kakao/cookie.js";
import { invalidMessage, lockedMessage } from "../../../_lib/auth/login.js";

const kakaoAudit = vi.hoisted(() => vi.fn());
vi.mock("../../../_lib/auth/kakao/audit.js", () => ({
  auditKakaoLink: kakaoAudit,
  hashKakaoId: () => "hashed",
}));
beforeEach(() => {
  kakaoAudit.mockClear();
});

import { createRootApp } from "../../../_lib/hono/root.js";
import { linkLogin } from "./link-login.js";

const app = createRootApp().route("/api/auth/kakao/link-login", linkLogin);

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

const LINK_PENDING = {
  mode: "link" as const,
  email: "sky@example.com",
  name: null,
  phone: null,
  birthDate: null,
  gender: null,
  kakaoId: 4012345678,
};
const PENDING_COOKIE = () =>
  `__Host-kakao_pending=${seal("pending", LINK_PENDING)}`;
const SIGNED_IN = {
  data: {
    user: { id: "u1" },
    session: {
      access_token: "at",
      refresh_token: "rt",
      expires_at: 1767225600,
    },
  },
  error: null,
};

function begin(outcome: string, attemptNo: number, retryAfter: number) {
  kit.state.rpc.fn_login_lock_begin = () => ({
    data: [
      {
        outcome,
        attempt_no: attemptNo,
        account_attempt_no: attemptNo,
        retry_after_s: retryAfter,
      },
    ],
    error: null,
  });
}

const post = (
  body: unknown = { password: "pw-123!" },
  headers: Record<string, string> = {
    cookie: PENDING_COOKIE(),
    "x-forwarded-for": "203.0.113.50",
  },
) =>
  app.request("/api/auth/kakao/link-login", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  begin("proceed", 1, 0);
  mocks.signIn.mockReset();
  mocks.signIn.mockResolvedValue(SIGNED_IN);
  mocks.notify.mockReset();
  mocks.notify.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/auth/kakao/link-login", () => {
  test("임시 보관 쿠키가 없으면 401 KAKAO_PENDING_MISSING 이고 로그인하지 않는다", async () => {
    const response = await post(undefined, {
      "x-forwarded-for": "203.0.113.50",
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_PENDING_MISSING",
    });
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  test("mode 가 signup 이면 409 KAKAO_PENDING_MODE_MISMATCH", async () => {
    const signup = seal("pending", { ...LINK_PENDING, mode: "signup" });
    const response = await post(undefined, {
      cookie: `__Host-kakao_pending=${signup}`,
      "x-forwarded-for": "203.0.113.50",
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_PENDING_MODE_MISMATCH",
    });
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  test("IP 를 모르면 400 CLIENT_IP_MISSING(로그인과 같다)", async () => {
    const response = await post(undefined, { cookie: PENDING_COOKIE() });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "CLIENT_IP_MISSING" });
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  test("비밀번호가 없으면 400 VALIDATION_FAILED", async () => {
    const response = await post({});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("성공: 임시 보관 이메일로 로그인하고 연결 행을 넣고 연결 알림톡을 보낸다", async () => {
    const response = await post();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      session: SIGNED_IN.data.session,
      linked: true,
    });
    expect(mocks.signIn).toHaveBeenCalledWith({
      email: "sky@example.com",
      password: "pw-123!",
    });
    expect(kit.state.inserts).toEqual([
      { table: "kakao_links", row: { user_id: "u1", kakao_id: 4012345678 } },
    ]);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      "kakaoLinked",
      expect.any(Date),
    );
    expect(setCookie(response, "__Host-kakao_pending")).toContain("Max-Age=0");
  });

  test("비밀번호가 틀리면 로그인과 같은 401 INVALID { failCount } 이고 쿠키를 남긴다", async () => {
    mocks.signIn.mockResolvedValue({
      data: { user: null, session: null },
      error: {
        status: 400,
        code: "invalid_credentials",
        message: "Invalid login credentials",
      },
    });
    const response = await post();
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "INVALID",
      detail: invalidMessage(1),
      failCount: 1,
    });
    expect(kit.state.inserts).toEqual([]);
    expect(setCookie(response, "__Host-kakao_pending")).toBeUndefined();
  });

  test("잠겼으면 429 LOCKED 와 Retry-After(로그인과 같다)", async () => {
    begin("locked", 6, 540);
    const response = await post();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("540");
    expect(await response.json()).toMatchObject({
      code: "LOCKED",
      detail: lockedMessage(540),
    });
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  test("선생님이면 세션만 주고 연결하지 않는다(linked:false)", async () => {
    kit.state.rows.teachers = (f) =>
      f.profile_id === "u1" ? { must_change_password: false } : null;
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ linked: false });
    expect(kit.state.inserts).toEqual([]);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(setCookie(response, "__Host-kakao_pending")).toContain("Max-Age=0");
  });

  test("연결하면 감사 로그 한 줄(source link-login)", async () => {
    expect((await post()).status).toBe(200);
    expect(kakaoAudit).toHaveBeenCalledTimes(1);
    expect(kakaoAudit).toHaveBeenCalledWith({
      event: "link",
      source: "link-login",
      userId: "u1",
      kakaoId: 4012345678,
      outcome: "linked",
    });
  });

  test("연결하지 않으면(관리자) 감사 로그가 없다", async () => {
    kit.state.rows.admin_members = (f) =>
      f.profile_id === "u1" ? { profile_id: "u1" } : null;
    expect((await post()).status).toBe(200);
    expect(kakaoAudit).not.toHaveBeenCalled();
  });

  test("관리자(admin_members)면 세션만 주고 연결하지 않는다(linked:false)", async () => {
    kit.state.rows.admin_members = (f) =>
      f.profile_id === "u1" ? { profile_id: "u1" } : null;
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ linked: false });
    expect(kit.state.inserts).toEqual([]);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test.each([
    ["이 회원에게 이미 카카오가 있다", "kakao_links_pkey"],
    ["그사이 이 카카오가 다른 회원에 연결됐다", "kakao_links_kakao_id_key"],
  ])("%s: 세션만 주고 linked:false, 알림톡 없음", async (_name, constraint) => {
    kit.state.insertErrors.kakao_links = {
      code: "23505",
      message: `duplicate key value violates unique constraint "${constraint}"`,
    };
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ linked: false });
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test("GET 은 405, Allow: POST", async () => {
    const response = await app.request("/api/auth/kakao/link-login");
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
