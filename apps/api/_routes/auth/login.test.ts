// POST /api/auth/login 계약 검증(스쿨멘토 서버 로그인, 실패 잠금).
//
// Hono 서브앱을 루트 앱에 붙여 app.request 로 부른다. 관리자 클라이언트
// (begin/end rpc, profiles 조회)는 createSupabaseAdmin 모킹으로, GoTrue 비밀번호
// 로그인은 @supabase/supabase-js 의 createClient 모킹으로 바꿔 끼운다.

import { createHash } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  beginResult: {
    data: [
      {
        outcome: "proceed",
        attempt_no: 1,
        account_attempt_no: 1,
        retry_after_s: 0,
      },
    ],
    error: null,
  } as { data: unknown; error: unknown },
  resolvedEmail: null as string | null,
  teacher: null as Record<string, unknown> | null,
  resolveError: null as unknown,
  signIn: vi.fn(),
  rpc: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => {
  const table = (name: string) => {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "ilike", "is", "limit"]) {
      chain[method] = () => chain;
    }
    chain.maybeSingle = async () => ({
      data: name === "teachers" ? state.teacher : null,
      error: null,
    });
    return chain;
  };
  return {
    getEnv: (...keys: string[]) => {
      for (const key of keys) if (process.env[key]) return process.env[key];
      return "";
    },
    isSupabaseConfigError: () => false,
    createSupabaseAdmin: () => ({
      from: table,
      rpc: (...args: unknown[]) => {
        state.rpc(...args);
        if (args[0] === "fn_login_resolve_email") {
          return Promise.resolve({
            data: state.resolvedEmail,
            error: state.resolveError,
          });
        }
        return Promise.resolve(
          args[0] === "fn_login_lock_begin"
            ? state.beginResult
            : { data: null, error: null },
        );
      },
    }),
  };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    state.createClient(...args);
    return { auth: { signInWithPassword: state.signIn } };
  },
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { login as loginRoute } from "#api/_routes/auth/login.js";

const app = createRootApp().route("/api/auth/login", loginRoute);

type Captured = {
  status: number;
  body: unknown;
  headers: Record<string, string>;
};

async function login(
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Captured> {
  const response = await app.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.50",
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const retryAfter = response.headers.get("retry-after");
  return {
    status: response.status,
    body: await response.json(),
    headers: retryAfter === null ? {} : { "Retry-After": retryAfter },
  };
}

const DECOY_EMAIL = "login-decoy-00000000@teacher.schoolmentor.kr";

function sha256Param(value: string): string {
  return `\\x${createHash("sha256").update(value).digest("hex")}`;
}

// 쌍 해시: sha256(0xff || sha256(계정 열쇠) || IP). scripts/b2b-login-attempts.spec.sql 의 pg_temp.ph 와 같다.
function pairParam(accountKey: string, ip: string): string {
  const account = createHash("sha256").update(accountKey).digest();
  const pair = createHash("sha256")
    .update(Buffer.concat([Buffer.from([0xff]), account, Buffer.from(ip)]))
    .digest("hex");
  return `\\x${pair}`;
}

const INVALID_CREDENTIALS = {
  data: { session: null, user: null },
  error: {
    status: 400,
    code: "invalid_credentials",
    message: "Invalid login credentials",
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  state.rpc.mockReset();
  process.env.SUPABASE_URL = "http://127.0.0.1:54421";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  state.beginResult = {
    data: [
      {
        outcome: "proceed",
        attempt_no: 1,
        account_attempt_no: 1,
        retry_after_s: 0,
      },
    ],
    error: null,
  };
  state.resolvedEmail = null;
  state.teacher = null;
  state.resolveError = null;
  state.signIn.mockResolvedValue(INVALID_CREDENTIALS);
});

describe("POST /api/auth/login", () => {
  test("x-forwarded-for 가 없으면 400 CLIENT_IP_MISSING 이고 DB 와 GoTrue 를 부르지 않는다", async () => {
    const result = await login(
      { identifier: "stu@example.com", password: "pw-1234" },
      { "x-forwarded-for": "" },
    );

    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({
      status: 400,
      code: "CLIENT_IP_MISSING",
      detail: "요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.signIn).not.toHaveBeenCalled();
  });

  test("틀린 비밀번호는 401 INVALID 와 실패 횟수 문구를 주고 end(invalid)를 부른다", async () => {
    state.beginResult = {
      data: [
        {
          outcome: "proceed",
          attempt_no: 2,
          account_attempt_no: 2,
          retry_after_s: 0,
        },
      ],
      error: null,
    };

    const r = await login({ identifier: "kim01", password: "wrong" });

    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      code: "INVALID",
      detail: "아이디 또는 비밀번호가 올바르지 않습니다. (실패 2/5회)",
      failCount: 2,
    });
    expect(state.rpc).toHaveBeenCalledWith("fn_login_lock_end", {
      p_account_hash: expect.any(String),
      p_pair_hash: expect.any(String),
      p_outcome: "invalid",
    });
  });

  test("성공하면 세션과 mustChangePassword, isTeacher 를 주고 end(success)를 부르며 첫 x-forwarded-for 를 Sb-Forwarded-For 로 보낸다", async () => {
    state.resolvedEmail = "kim01@teacher.schoolmentor.kr";
    state.teacher = { must_change_password: true };
    state.signIn.mockResolvedValue({
      data: {
        user: { id: "u1" },
        session: {
          access_token: "at",
          refresh_token: "rt",
          expires_at: 1234,
          user: { id: "u1" },
        },
      },
      error: null,
    });

    const r = await login(
      { identifier: " Kim01 ", password: "pw" },
      { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    );

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      session: { access_token: "at", refresh_token: "rt", expires_at: 1234 },
      mustChangePassword: true,
      isTeacher: true,
    });
    expect(state.rpc).toHaveBeenCalledWith("fn_login_resolve_email", {
      p_username: "kim01",
    });
    expect(state.signIn).toHaveBeenCalledWith({
      email: "kim01@teacher.schoolmentor.kr",
      password: "pw",
    });
    expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
      p_account_hash: expect.any(String),
      p_pair_hash: expect.any(String),
      p_outcome: "success",
    });
    expect(state.createClient).toHaveBeenCalledWith(
      "http://127.0.0.1:54421",
      "sb_secret_test",
      expect.objectContaining({
        global: { headers: { "Sb-Forwarded-For": "1.2.3.4" } },
      }),
    );
  });

  test("교사 행이 없는 계정은 isTeacher false, mustChangePassword false 를 준다", async () => {
    state.resolvedEmail = "stu@example.com";
    state.teacher = null;
    state.signIn.mockResolvedValue({
      data: {
        user: { id: "u2" },
        session: { access_token: "at", refresh_token: "rt", expires_at: 1234 },
      },
      error: null,
    });

    const r = await login({ identifier: "stu01", password: "pw" });

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      mustChangePassword: false,
      isTeacher: false,
    });
  });

  test("잠금 중이면 429 LOCKED 와 남은 분(올림)을 주고 GoTrue 와 end 를 부르지 않는다", async () => {
    state.beginResult = {
      data: [
        {
          outcome: "locked",
          attempt_no: 5,
          account_attempt_no: 5,
          retry_after_s: 301,
        },
      ],
      error: null,
    };

    const r = await login({ identifier: "kim01", password: "pw" });

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      code: "LOCKED",
      detail:
        "로그인에 5회 연속 실패하여 10분 동안 로그인할 수 없습니다. 약 6분 후에 다시 시도해 주세요.",
    });
    expect(r.headers["Retry-After"]).toBe("301");
    expect(state.signIn).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalledWith(
      "fn_login_lock_end",
      expect.anything(),
    );
  });

  test.each([
    ["GoTrue 429", { status: 429, code: "over_request_rate_limit" }],
    ["GoTrue 5xx", { status: 502, code: "unexpected_failure" }],
    ["네트워크 오류", { status: 0, name: "AuthRetryableFetchError" }],
  ])(
    "%s 는 503 RETRY 를 주고 end(error)로 이번 시도를 취소한다",
    async (_name, error) => {
      state.signIn.mockResolvedValue({
        data: { session: null, user: null },
        error,
      });

      const r = await login({ identifier: "kim01", password: "pw" });

      expect(r.status).toBe(503);
      expect(r.body).toMatchObject({
        code: "RETRY",
        detail: "잠시 후 다시 시도해 주세요.",
      });
      expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
        p_account_hash: expect.any(String),
        p_pair_hash: expect.any(String),
        p_outcome: "error",
        p_attempt_no: 1,
        p_account_attempt_no: 1,
      });
    },
  );

  test("차단된 계정(user_banned)은 INVALID 로 매핑되고 실패로 센다", async () => {
    state.signIn.mockResolvedValue({
      data: { session: null, user: null },
      error: { status: 403, code: "user_banned", message: "User is banned" },
    });

    const r = await login({ identifier: "kim01", password: "pw" });

    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      code: "INVALID",
      detail: "아이디 또는 비밀번호가 올바르지 않습니다. (실패 1/5회)",
      failCount: 1,
    });
    expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
      p_account_hash: expect.any(String),
      p_pair_hash: expect.any(String),
      p_outcome: "invalid",
    });
  });

  describe("가입이 끝나지 않은 이메일(email_not_confirmed)", () => {
    const NOT_CONFIRMED = {
      data: { session: null, user: null },
      error: {
        status: 400,
        code: "email_not_confirmed",
        message: "Email not confirmed",
      },
    };
    const NOT_CONFIRMED_BODY = {
      code: "EMAIL_NOT_CONFIRMED",
      detail: "가입이 끝나지 않은 이메일입니다. 회원가입을 다시 진행해 주세요.",
    };

    test("403 EMAIL_NOT_CONFIRMED 를 주고 end(error)로 이번 시도를 세지 않는다", async () => {
      state.beginResult = {
        data: [
          {
            outcome: "proceed",
            attempt_no: 3,
            account_attempt_no: 17,
            retry_after_s: 0,
          },
        ],
        error: null,
      };
      state.signIn.mockResolvedValue(NOT_CONFIRMED);

      const r = await login({ identifier: "stu@example.com", password: "pw" });

      expect(r.status).toBe(403);
      expect(r.body).toMatchObject(NOT_CONFIRMED_BODY);
      expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
        p_account_hash: expect.any(String),
        p_pair_hash: expect.any(String),
        p_outcome: "error",
        p_attempt_no: 3,
        p_account_attempt_no: 17,
      });
    });

    test("5번째 시도여도 LOCKED 가 아니라 EMAIL_NOT_CONFIRMED 를 주고 같은 attempt_no 로 취소한다", async () => {
      state.beginResult = {
        data: [
          {
            outcome: "proceed",
            attempt_no: 5,
            account_attempt_no: 5,
            retry_after_s: 600,
          },
        ],
        error: null,
      };
      state.signIn.mockResolvedValue(NOT_CONFIRMED);

      const r = await login({ identifier: "stu@example.com", password: "pw" });

      expect(r.status).toBe(403);
      expect(r.body).toMatchObject(NOT_CONFIRMED_BODY);
      expect(r.headers["Retry-After"]).toBeUndefined();
      expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
        p_account_hash: expect.any(String),
        p_pair_hash: expect.any(String),
        p_outcome: "error",
        p_attempt_no: 5,
        p_account_attempt_no: 5,
      });
    });

    test("미확인 계정에 틀린 비밀번호(invalid_credentials)는 지금처럼 401 INVALID 로 세어진다", async () => {
      state.signIn.mockResolvedValue(INVALID_CREDENTIALS);

      const r = await login({ identifier: "stu@example.com", password: "bad" });

      expect(r.status).toBe(401);
      expect(r.body).toMatchObject({ code: "INVALID" });
      expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
        p_account_hash: expect.any(String),
        p_pair_hash: expect.any(String),
        p_outcome: "invalid",
      });
    });

    test("모르는 식별자(대역 주소)는 어떤 GoTrue 응답에도 EMAIL_NOT_CONFIRMED 를 주지 않는다", async () => {
      state.resolvedEmail = null;
      state.signIn.mockResolvedValue(NOT_CONFIRMED);

      const r = await login({ identifier: "nobody", password: "pw" });

      expect(r.status).toBe(401);
      expect(r.body).toMatchObject({ code: "INVALID" });
      expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
        p_account_hash: expect.any(String),
        p_pair_hash: expect.any(String),
        p_outcome: "invalid",
      });
    });
  });

  test("@ 가 들어 있으면 이메일로 그대로 GoTrue 에 보낸다", async () => {
    await login({ identifier: " Parent@Example.com ", password: "pw" });

    expect(state.signIn).toHaveBeenCalledWith({
      email: "parent@example.com",
      password: "pw",
    });
  });

  test("@ 없는 학생 아이디는 profiles.username 으로 찾은 이메일로 보낸다", async () => {
    state.resolvedEmail = "stu@example.com";

    await login({ identifier: "STU01", password: "pw" });

    expect(state.signIn).toHaveBeenCalledWith({
      email: "stu@example.com",
      password: "pw",
    });
  });

  test("합성 도메인으로 끝나는 식별자는 모르는 아이디로 보고 실패로 세되 GoTrue 에는 고정된 없는 주소로 한 번 묻는다", async () => {
    const r = await login({
      identifier: "kim01@teacher.schoolmentor.kr",
      password: "pw",
    });

    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      code: "INVALID",
      detail: "아이디 또는 비밀번호가 올바르지 않습니다. (실패 1/5회)",
      failCount: 1,
    });
    expect(state.signIn).toHaveBeenCalledTimes(1);
    expect(state.signIn).toHaveBeenCalledWith({
      email: DECOY_EMAIL,
      password: "pw",
    });
    expect(state.rpc).toHaveBeenLastCalledWith("fn_login_lock_end", {
      p_account_hash: expect.any(String),
      p_pair_hash: expect.any(String),
      p_outcome: "invalid",
    });
  });

  test("모르는 아이디도 알려진 아이디와 같이 GoTrue 를 한 번 부른다(응답 시간 평준화)", async () => {
    state.resolvedEmail = null;
    await login({ identifier: "nobody", password: "pw" });
    expect(state.signIn).toHaveBeenCalledTimes(1);
    expect(state.signIn).toHaveBeenLastCalledWith({
      email: DECOY_EMAIL,
      password: "pw",
    });

    state.resolvedEmail = "kim01@teacher.schoolmentor.kr";
    await login({ identifier: "kim01", password: "pw" });
    expect(state.signIn).toHaveBeenCalledTimes(2);
    expect(state.signIn).toHaveBeenLastCalledWith({
      email: "kim01@teacher.schoolmentor.kr",
      password: "pw",
    });
  });

  test("고정된 없는 주소가 성공으로 돌아와도 로그인시키지 않는다", async () => {
    state.signIn.mockResolvedValue({
      data: {
        user: { id: "ghost" },
        session: { access_token: "at", refresh_token: "rt", expires_at: 1 },
      },
      error: null,
    });

    const r = await login({
      identifier: "kim01@teacher.schoolmentor.kr",
      password: "pw",
    });

    expect(r.status).toBe(401);
  });

  test("없는 아이디와 틀린 비밀번호는 상태와 본문이 같다", async () => {
    state.resolvedEmail = null;
    const unknown = await login({ identifier: "nobody", password: "pw" });
    state.resolvedEmail = "kim01@teacher.schoolmentor.kr";
    const wrong = await login({ identifier: "kim01", password: "bad" });

    expect(unknown.status).toBe(wrong.status);
    expect(unknown.body).toEqual(wrong.body);
  });

  test("식별자는 trim 과 소문자로 정규화한 값으로 해시한다", async () => {
    await login({ identifier: " KIM01 ", password: "pw" });
    await login({ identifier: "kim01", password: "pw" });

    const hashes = state.rpc.mock.calls
      .filter((c) => c[0] === "fn_login_lock_begin")
      .map((c) => (c[1] as { p_account_hash: string }).p_account_hash);
    expect(hashes[0]).toMatch(/^\\x[0-9a-f]{64}$/);
    expect(hashes[0]).toBe(hashes[1]);
  });

  test("아이디와 그 계정의 이메일은 같은 잠금 열쇠를 쓴다(10번 추측 방지)", async () => {
    state.resolvedEmail = "stu@example.com";
    await login({ identifier: "STU01", password: "pw" });
    state.resolvedEmail = null;
    await login({ identifier: " Stu@Example.com ", password: "pw" });

    const hashes = state.rpc.mock.calls
      .filter((c) => c[0] === "fn_login_lock_begin")
      .map((c) => (c[1] as { p_account_hash: string }).p_account_hash);
    expect(hashes[0]).toBe(sha256Param("stu@example.com"));
    expect(hashes[1]).toBe(hashes[0]);
  });

  test("계정 해시와 (계정, 요청 IP) 쌍 해시로 begin 을 부르고 IP 가 다르면 쌍 해시만 다르다", async () => {
    state.resolvedEmail = "stu@example.com";
    await login(
      { identifier: "STU01", password: "pw" },
      { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    );
    await login(
      { identifier: "STU01", password: "pw" },
      { "x-forwarded-for": "9.9.9.9" },
    );

    const begins = state.rpc.mock.calls
      .filter((c) => c[0] === "fn_login_lock_begin")
      .map((c) => c[1]);
    expect(begins).toEqual([
      {
        p_account_hash: sha256Param("stu@example.com"),
        p_pair_hash: pairParam("stu@example.com", "1.2.3.4"),
      },
      {
        p_account_hash: sha256Param("stu@example.com"),
        p_pair_hash: pairParam("stu@example.com", "9.9.9.9"),
      },
    ]);
  });

  test("계정이 없는 아이디는 이메일과 겹치지 않는 열쇠를 쓴다", async () => {
    state.resolvedEmail = null;
    await login({ identifier: " Nobody ", password: "pw" });

    expect(state.rpc).toHaveBeenCalledWith("fn_login_lock_begin", {
      p_account_hash: sha256Param("unknown:nobody"),
      p_pair_hash: expect.any(String),
    });
  });

  // 아는 아이디만 합성 주소와 열쇠를 나눠 가지면, 두 번째 응답의 실패 횟수로 아이디가 있는지 알 수 있다.
  test.each([
    ["있는 발급 아이디", "wp27abcd", "wp27abcd@teacher.schoolmentor.kr"],
    ["없는 발급 아이디", "wp27abcd", null],
    [
      "있는 선생님 아이디",
      "abcd2345efgh67",
      "abcd2345efgh67@teacher.schoolmentor.kr",
    ],
    ["없는 선생님 아이디", "abcd2345efgh67", null],
  ])(
    "%s: 아이디에 이어 합성 주소를 보내도 실패 횟수는 늘지 않는다",
    async (_name, id, resolvedEmail) => {
      const counts = new Map<string, number>();
      state.rpc.mockImplementation((name: string, args: unknown) => {
        if (name !== "fn_login_lock_begin") return;
        const key = (args as { p_pair_hash: string }).p_pair_hash;
        const attempt_no = (counts.get(key) ?? 0) + 1;
        counts.set(key, attempt_no);
        state.beginResult = {
          data: [
            {
              outcome: "proceed",
              attempt_no,
              account_attempt_no: attempt_no,
              retry_after_s: 0,
            },
          ],
          error: null,
        };
      });
      state.resolvedEmail = resolvedEmail;

      const first = await login({ identifier: id, password: "bad" });
      const second = await login({
        identifier: `${id}@teacher.schoolmentor.kr`,
        password: "bad",
      });

      expect(first.body).toMatchObject({ failCount: 1 });
      expect(second.body).toMatchObject({ failCount: 1 });
    },
  );

  test("5번째 실패는 429 LOCKED 로 잠금 문구를 준다", async () => {
    state.beginResult = {
      data: [
        {
          outcome: "proceed",
          attempt_no: 5,
          account_attempt_no: 5,
          retry_after_s: 600,
        },
      ],
      error: null,
    };

    const r = await login({ identifier: "kim01", password: "bad" });

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      code: "LOCKED",
      detail:
        "로그인에 5회 연속 실패하여 10분 동안 로그인할 수 없습니다. 약 10분 후에 다시 시도해 주세요.",
    });
    expect(r.headers["Retry-After"]).toBe("600");
  });

  test("계정 전체 50번째 실패는 쌍 횟수가 5 미만이어도 같은 429 LOCKED 문구를 준다", async () => {
    state.beginResult = {
      data: [
        {
          outcome: "proceed",
          attempt_no: 2,
          account_attempt_no: 50,
          retry_after_s: 600,
        },
      ],
      error: null,
    };

    const r = await login({ identifier: "kim01", password: "bad" });

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      code: "LOCKED",
      detail:
        "로그인에 5회 연속 실패하여 10분 동안 로그인할 수 없습니다. 약 10분 후에 다시 시도해 주세요.",
    });
    expect(r.headers["Retry-After"]).toBe("600");
  });

  test("begin 이 실패하면 503 RETRY 이고 GoTrue 를 부르지 않는다", async () => {
    state.beginResult = { data: null, error: { code: "XX000" } };

    const r = await login({ identifier: "kim01", password: "pw" });

    expect(r.status).toBe(503);
    expect(state.signIn).not.toHaveBeenCalled();
  });

  test("이메일 조회가 실패하면 503 RETRY 이고 시도를 세지 않으며 GoTrue 도 부르지 않는다", async () => {
    state.resolveError = { code: "XX000" };

    const r = await login({ identifier: "kim01", password: "pw" });

    expect(r.status).toBe(503);
    expect(state.signIn).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalledWith(
      "fn_login_lock_begin",
      expect.anything(),
    );
  });

  test.each([
    ["본문 없음", undefined],
    ["빈 아이디", { identifier: "  ", password: "pw" }],
    ["빈 비밀번호", { identifier: "kim01", password: "" }],
    ["문자열 아님", { identifier: 1, password: "pw" }],
    ["너무 긴 아이디", { identifier: "a".repeat(101), password: "pw" }],
    ["너무 긴 비밀번호", { identifier: "kim01", password: "p".repeat(257) }],
  ])("%s 는 400 이고 시도를 세지 않는다", async (_name, body) => {
    const r = await login(body);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    // 본문이 없으면 깨진 JSON 이라 필드 오류가 없다.
    if (body !== undefined) {
      expect(r.body).toMatchObject({
        errors: [{ message: "아이디와 비밀번호를 입력해 주세요." }],
      });
    }
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.signIn).not.toHaveBeenCalled();
  });

  test("begin 이 PGRST202 를 돌려줘도 다른 begin 오류와 같은 503 RETRY 이고 옛 함수를 부르지 않는다", async () => {
    state.beginResult = {
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    };

    const r = await login({ identifier: "kim01", password: "pw" });

    expect(r.status).toBe(503);
    expect(state.signIn).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalledWith(
      "fn_login_attempt_begin",
      expect.anything(),
    );
    expect(state.rpc).not.toHaveBeenCalledWith(
      "fn_login_attempt_end",
      expect.anything(),
    );
  });
});
