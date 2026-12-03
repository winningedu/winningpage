// GET /api/auth/kakao/callback 계약 검증. 늘 결과 화면으로 302 하고 JSON 오류를 내지 않는다. 결과 규칙은 CONTRACT 4절 순서.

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
  exchange: vi.fn(),
  me: vi.fn(),
  issue: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("../../../_lib/auth/kakao/client.js", () => ({
  exchangeCode: mocks.exchange,
  fetchKakaoUser: mocks.me,
}));
vi.mock("../../../_lib/auth/kakao/session.js", () => ({
  issueSession: mocks.issue,
}));
vi.mock("../../../_lib/auth/kakao/notify.js", () => ({
  notifyKakaoLink: mocks.notify,
}));

import { open, seal } from "../../../_lib/auth/kakao/cookie.js";

const kakaoAudit = vi.hoisted(() => vi.fn());
vi.mock("../../../_lib/auth/kakao/audit.js", () => ({
  auditKakaoLink: kakaoAudit,
  hashKakaoId: () => "hashed",
}));
beforeEach(() => {
  kakaoAudit.mockClear();
});

import { createRootApp } from "../../../_lib/hono/root.js";
import { callback } from "./callback.js";

const app = createRootApp().route("/api/auth/kakao/callback", callback);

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

/** Set-Cookie 의 값 부분. */
function cookieValue(response: Response, name: string): string | undefined {
  return setCookie(response, name)
    ?.slice(name.length + 1)
    .split(";")[0];
}

const NONCE = "n".repeat(43);
const KAKAO_ID = 4012345678;
const ACCOUNT = {
  email: "Sky@Example.com",
  is_email_valid: true,
  is_email_verified: true,
  name: " 김하늘 ",
  phone_number: "+82 10-1234-5678",
  birthyear: "2008",
  birthday: "0304",
  birthday_type: "SOLAR",
  gender: "female",
};
const SESSION = {
  access_token: "at",
  refresh_token: "rt",
  expires_at: 1767225600,
};
const IP = { "x-forwarded-for": "203.0.113.50" };

const stateCookie = (intent: string, userId: string | null = null) =>
  `__Host-kakao_state=${seal("state", { nonce: NONCE, intent, userId })}`;

async function callbackWith(
  query: string,
  headers: Record<string, string> = { cookie: stateCookie("login"), ...IP },
) {
  return app.request(`/api/auth/kakao/callback?${query}`, { headers });
}

/** Location 의 결과 화면과 result, intent. */
function landing(response: Response) {
  const url = new URL(response.headers.get("location") ?? "about:blank");
  return {
    page: url.origin + url.pathname,
    result: url.searchParams.get("result"),
    intent: url.searchParams.get("intent"),
  };
}

const OK_QUERY = `code=abc&state=${NONCE}`;
let logs: string[];

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  mocks.exchange.mockReset();
  mocks.exchange.mockResolvedValue("kakao-access-token");
  mocks.me.mockReset();
  mocks.me.mockResolvedValue({ kakaoId: KAKAO_ID, account: ACCOUNT });
  mocks.issue.mockReset();
  mocks.issue.mockResolvedValue(SESSION);
  mocks.notify.mockReset();
  mocks.notify.mockResolvedValue(undefined);
  kit.state.rpc.check_email_signup_state = () => ({
    data: "available",
    error: null,
  });
  kit.state.rpc.fn_kakao_signup_leftover = () => ({
    data: { outcome: "ok", user_id: "old-1" },
    error: null,
  });
  logs = [];
  const capture = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  vi.spyOn(console, "error").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  vi.spyOn(console, "info").mockImplementation(capture);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("공통", () => {
  test("302 로 결과 화면에 보내고 no-store, state 쿠키를 지운다", async () => {
    const response = await callbackWith(OK_QUERY);
    expect(response.status).toBe(302);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(landing(response)).toEqual({
      page: "https://www.winning.example/login/kakao",
      result: "signup",
      intent: "login",
    });
    expect(setCookie(response, "__Host-kakao_state")).toContain("Max-Age=0");
  });

  test("사이트 주소 환경변수가 없으면 보낼 곳이 없어 500", async () => {
    const headers = { cookie: stateCookie("login"), ...IP };
    vi.stubEnv("PUBLIC_SITE_URL", "");
    vi.stubEnv("VITE_SITE_URL", "");
    const response = await callbackWith(OK_QUERY, headers);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "INTERNAL_ERROR" });
  });

  test("서명 키가 없으면 error 로 보낸다", async () => {
    const headers = { cookie: stateCookie("login"), ...IP };
    vi.stubEnv("KAKAO_SIGNING_SECRET", "");
    const response = await callbackWith(OK_QUERY, headers);
    expect(response.status).toBe(302);
    expect(landing(response).result).toBe("error");
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  test("HEAD, POST 는 405 이고 Allow 는 GET 만", async () => {
    for (const method of ["HEAD", "POST"]) {
      const response = await app.request(
        `/api/auth/kakao/callback?${OK_QUERY}`,
        {
          method,
          headers: { cookie: stateCookie("login"), ...IP },
        },
      );
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("GET");
    }
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
});

describe("1. 취소와 state", () => {
  test("error=access_denied 는 cancelled(출발 intent 유지)", async () => {
    const response = await callbackWith(`error=access_denied&state=${NONCE}`, {
      cookie: stateCookie("signup"),
    });
    expect(landing(response)).toMatchObject({
      result: "cancelled",
      intent: "signup",
    });
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  test("다른 error 는 error", async () => {
    const response = await callbackWith(`error=server_error&state=${NONCE}`);
    expect(landing(response)).toMatchObject({
      result: "error",
      intent: "login",
    });
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  test("state 쿠키가 없으면 error, intent 는 login", async () => {
    const response = await callbackWith(OK_QUERY, IP);
    expect(landing(response)).toMatchObject({
      result: "error",
      intent: "login",
    });
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  test("state 가 다르면 error, intent 는 login", async () => {
    const response = await callbackWith(`code=abc&state=${"m".repeat(43)}`, {
      cookie: stateCookie("signup"),
      ...IP,
    });
    expect(landing(response)).toMatchObject({
      result: "error",
      intent: "login",
    });
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  test("code 가 없으면 error", async () => {
    const response = await callbackWith(`state=${NONCE}`);
    expect(landing(response).result).toBe("error");
  });

  test("토큰이나 사용자 정보 호출이 실패하면 error", async () => {
    mocks.exchange.mockRejectedValueOnce(
      new Error("kakao token failed status=401"),
    );
    expect(landing(await callbackWith(OK_QUERY)).result).toBe("error");
    mocks.me.mockRejectedValueOnce(new Error("kakao me failed status=500"));
    expect(landing(await callbackWith(OK_QUERY)).result).toBe("error");
    expect(logs.join("\n")).toContain("[auth/kakao/callback]");
  });
});

describe("2. intent=link", () => {
  const LINK = () => ({ cookie: stateCookie("link", "u1"), ...IP });

  test("연결 행을 넣고 연결 알림톡, linked", async () => {
    const response = await callbackWith(OK_QUERY, LINK());
    expect(landing(response)).toMatchObject({
      result: "linked",
      intent: "link",
    });
    expect(kit.state.inserts).toEqual([
      { table: "kakao_links", row: { user_id: "u1", kakao_id: KAKAO_ID } },
    ]);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      "kakaoLinked",
      expect.any(Date),
    );
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  test("연결하면 감사 로그 한 줄(source mypage), 다른 회원 것이면 없다", async () => {
    await callbackWith(OK_QUERY, LINK());
    expect(kakaoAudit).toHaveBeenCalledTimes(1);
    expect(kakaoAudit).toHaveBeenCalledWith({
      event: "link",
      source: "mypage",
      userId: "u1",
      kakaoId: KAKAO_ID,
      outcome: "linked",
    });
    kakaoAudit.mockClear();
    kit.state.rows.kakao_links = (f) =>
      f.kakao_id === KAKAO_ID ? { user_id: "u2" } : null;
    await callbackWith(OK_QUERY, LINK());
    expect(kakaoAudit).not.toHaveBeenCalled();
  });

  test("이 카카오가 다른 회원에 연결돼 있으면 linked_to_other", async () => {
    kit.state.rows.kakao_links = (f) =>
      f.kakao_id === KAKAO_ID ? { user_id: "u2" } : null;
    const response = await callbackWith(OK_QUERY, LINK());
    expect(landing(response).result).toBe("linked_to_other");
    expect(kit.state.inserts).toEqual([]);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test("이미 같은 카카오가 이 회원에 있으면 linked(다시 넣지 않고 알림톡 없음)", async () => {
    kit.state.rows.kakao_links = (f) =>
      f.kakao_id === KAKAO_ID ? { user_id: "u1" } : null;
    const response = await callbackWith(OK_QUERY, LINK());
    expect(landing(response).result).toBe("linked");
    expect(kit.state.inserts).toEqual([]);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test.each([
    ["kakao_links_pkey", "already_linked"],
    ["kakao_links_kakao_id_key", "linked_to_other"],
  ])("키 충돌 %s 는 %s", async (constraint, result) => {
    kit.state.insertErrors.kakao_links = {
      code: "23505",
      message: `duplicate key value violates unique constraint "${constraint}"`,
    };
    const response = await callbackWith(OK_QUERY, LINK());
    expect(landing(response).result).toBe(result);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  test("link 인데 회원 id 가 없으면 error", async () => {
    const response = await callbackWith(OK_QUERY, {
      cookie: stateCookie("link"),
      ...IP,
    });
    expect(landing(response)).toMatchObject({
      result: "error",
      intent: "link",
    });
    expect(kit.state.inserts).toEqual([]);
  });
});

describe("3. 연결된 카카오", () => {
  beforeEach(() => {
    kit.state.rows.kakao_links = (f) =>
      f.kakao_id === KAKAO_ID ? { user_id: "u1" } : null;
  });

  test("세션을 발급해 세션 교환 쿠키(60초)에 넣고 session", async () => {
    const response = await callbackWith(OK_QUERY, {
      cookie: stateCookie("signup"),
      ...IP,
    });
    expect(landing(response)).toMatchObject({
      result: "session",
      intent: "signup",
    });
    expect(mocks.issue).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      "203.0.113.50",
    );
    const line = setCookie(response, "__Host-kakao_session") ?? "";
    expect(line).toContain("Max-Age=60");
    expect(
      open("session", cookieValue(response, "__Host-kakao_session") ?? ""),
    ).toEqual(SESSION);
    expect(response.headers.get("location")).not.toContain("at");
  });

  test("IP 를 모르면 세션을 발급하지 않고 error", async () => {
    const response = await callbackWith(OK_QUERY, {
      cookie: stateCookie("login"),
    });
    expect(landing(response).result).toBe("error");
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  test("세션 발급이 실패하면 error", async () => {
    mocks.issue.mockRejectedValueOnce(new Error("verifyOtp failed"));
    expect(landing(await callbackWith(OK_QUERY)).result).toBe("error");
    expect(
      setCookie(await callbackWith(OK_QUERY), "__Host-kakao_session"),
    ).toBeDefined();
  });
});

describe("3. 세션 발급 거절", () => {
  test("관리자, 선생님, 정지 계정이라 발급을 거절하면 error 이고 세션 쿠키가 없다", async () => {
    kit.state.rows.kakao_links = (f) =>
      f.kakao_id === KAKAO_ID ? { user_id: "u1" } : null;
    mocks.issue.mockRejectedValue(
      new Error("kakao session: not a kakao target"),
    );
    const response = await callbackWith(OK_QUERY);
    expect(landing(response).result).toBe("error");
    expect(setCookie(response, "__Host-kakao_session")).toBeUndefined();
  });
});

describe("4. 이메일 미인증", () => {
  test.each([
    ["이메일 없음", { ...ACCOUNT, email: null }],
    ["인증 안 됨", { ...ACCOUNT, is_email_verified: false }],
    ["유효하지 않음", { ...ACCOUNT, is_email_valid: false }],
    [
      "선생님 합성 도메인",
      { ...ACCOUNT, email: "t01@teacher.schoolmentor.kr" },
    ],
  ])(
    "%s: email_unverified 이고 아무것도 두지 않는다",
    async (_name, account) => {
      mocks.me.mockResolvedValue({ kakaoId: KAKAO_ID, account });
      const response = await callbackWith(OK_QUERY);
      expect(landing(response).result).toBe("email_unverified");
      expect(setCookie(response, "__Host-kakao_pending")).toBeUndefined();
      expect(kit.state.events).not.toContain("rpc:check_email_signup_state");
    },
  );
});

describe("5, 6. 연결 없는 카카오", () => {
  test("taken: 회원번호와 이메일만 담은 link 임시 보관, link_required", async () => {
    const calls: unknown[] = [];
    kit.state.rpc.check_email_signup_state = (args) => {
      calls.push(args);
      return { data: "taken", error: null };
    };
    const response = await callbackWith(OK_QUERY);
    expect(landing(response).result).toBe("link_required");
    expect(calls).toEqual([{ p_email: "sky@example.com" }]);
    const line = setCookie(response, "__Host-kakao_pending") ?? "";
    expect(line).not.toContain("Max-Age");
    expect(
      open("pending", cookieValue(response, "__Host-kakao_pending") ?? ""),
    ).toEqual({
      mode: "link",
      email: "sky@example.com",
      name: null,
      phone: null,
      birthDate: null,
      gender: null,
      kakaoId: KAKAO_ID,
    });
  });

  test.each(["available", "resumable_unverified", "resumable_verified"])(
    "%s: 미리 채울 값을 담은 signup 임시 보관, signup",
    async (state) => {
      kit.state.rpc.check_email_signup_state = () => ({
        data: state,
        error: null,
      });
      const response = await callbackWith(OK_QUERY, {
        cookie: stateCookie("signup"),
        ...IP,
      });
      expect(landing(response)).toMatchObject({
        result: "signup",
        intent: "signup",
      });
      expect(
        open("pending", cookieValue(response, "__Host-kakao_pending") ?? ""),
      ).toEqual({
        mode: "signup",
        email: "sky@example.com",
        name: "김하늘",
        phone: "01012345678",
        birthDate: "2008-03-04",
        gender: "female",
        kakaoId: KAKAO_ID,
      });
      expect(mocks.issue).not.toHaveBeenCalled();
    },
  );

  test.each(["resumable_unverified", "resumable_verified"])(
    "%s: 관리자 모양 계정 등 잔여물이 아니면(refused) error 이고 임시 보관을 주지 않는다",
    async (state) => {
      kit.state.rpc.check_email_signup_state = () => ({
        data: state,
        error: null,
      });
      kit.state.rpc.fn_kakao_signup_leftover = () => ({
        data: { outcome: "refused" },
        error: null,
      });
      const response = await callbackWith(OK_QUERY);
      expect(landing(response).result).toBe("error");
      expect(setCookie(response, "__Host-kakao_pending")).toBeUndefined();
      expect(logs.join("\n")).toContain("leftover_refused");
    },
  );

  test("available 이면 잔여물 판정을 부르지 않는다", async () => {
    await callbackWith(OK_QUERY);
    expect(kit.state.events).not.toContain("rpc:fn_kakao_signup_leftover");
  });

  test("가입 상태를 읽지 못하면 error 이고 로그에 이메일, 이름, 번호가 없다", async () => {
    kit.state.rpc.check_email_signup_state = () => ({
      data: null,
      error: { message: "boom" },
    });
    const response = await callbackWith(OK_QUERY);
    expect(landing(response).result).toBe("error");
    expect(setCookie(response, "__Host-kakao_pending")).toBeUndefined();
    const joined = logs.join("\n").toLowerCase();
    expect(joined).toContain("[auth/kakao/callback]");
    expect(joined).not.toContain("sky@example.com");
    expect(joined).not.toContain("김하늘");
    expect(joined).not.toContain("010");
  });

  test("모르는 가입 상태 값은 error", async () => {
    kit.state.rpc.check_email_signup_state = () => ({
      data: "weird",
      error: null,
    });
    expect(landing(await callbackWith(OK_QUERY)).result).toBe("error");
  });
});
