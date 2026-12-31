// 발급 계정의 처음 로그인. POST /api/auth/login 의 임시 비밀번호 판정과 POST /api/auth/first-login.
//
// DB 와 GoTrue 는 작은 가짜로 바꿔 끼운다. 비밀번호, 아이디, 주소는 모두 지어낸 값이다.

import { scrypt } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { hashTempPassword } from "#api/_lib/console/teacherAccounts.js";

const TEMP = "Temp234!ab";
const LOGIN_ID = "wp27ABCD";
const EMAIL = "wp27abcd@teacher.schoolmentor.kr";

type Failure = { data?: unknown; error: unknown };

const state = vi.hoisted(() => ({
  row: null as null | {
    profile_id: string;
    temp_password_hash: string | null;
    temp_expires_at: string;
  },
  readError: null as unknown,
  authPassword: "nobody-knows",
  attemptNo: 1,
  retryAfter: 0,
  outcome: "proceed",
  rpcErrors: {} as Record<string, unknown>,
  signIn: vi.fn(),
  updateUser: vi.fn(),
  rpc: vi.fn(),
  read: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => {
  const table = (name: string) => {
    const filters: Record<string, unknown> = {};
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    for (const method of ["eq", "ilike"]) {
      chain[method] = (column: string, value: unknown) => {
        filters[column] = value;
        return chain;
      };
    }
    chain.maybeSingle = async () => {
      if (name !== "issued_accounts") return { data: null, error: null };
      state.read(filters);
      if (state.readError) return { data: null, error: state.readError };
      const username = filters["profiles.username"];
      const found =
        typeof username === "string"
          ? username.toLowerCase() === "wp27abcd"
          : filters.profile_id === state.row?.profile_id;
      return {
        data: found && state.row ? { ...state.row } : null,
        error: null,
      };
    };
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
      auth: { admin: { updateUserById: state.updateUser } },
      rpc: async (name: string, args: Record<string, unknown>) => {
        state.rpc(name, args);
        if (state.rpcErrors[name]) {
          return { data: null, error: state.rpcErrors[name] };
        }
        if (name === "fn_login_resolve_email") {
          const known = args.p_username === "wp27abcd" && state.row;
          return { data: known ? EMAIL : null, error: null };
        }
        if (name === "fn_login_lock_begin") {
          return {
            data: [
              {
                outcome: state.outcome,
                attempt_no: state.attemptNo,
                account_attempt_no: state.attemptNo,
                retry_after_s: state.retryAfter,
              },
            ],
            error: null,
          };
        }
        const row = state.row;
        if (name === "fn_first_password_claim") {
          const live =
            row !== null &&
            row.temp_password_hash === args.p_temp_hash &&
            Date.parse(row.temp_expires_at) > Date.now();
          if (live) row.temp_password_hash = null;
          return { data: live, error: null };
        }
        if (name === "fn_first_password_restore") {
          // DB 처럼 자리를 잡을 때의 기한이 그대로인 행만 되돌린다.
          const empty =
            row !== null &&
            row.temp_password_hash === null &&
            row.temp_expires_at === args.p_temp_expires_at;
          if (empty) row.temp_password_hash = args.p_temp_hash as string;
          return { data: empty, error: null };
        }
        return { data: null, error: null };
      },
    }),
  };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithPassword: state.signIn } }),
}));

// 임시 비밀번호 견주기는 scrypt 한 번이다. 호출 수로 가짜 해시 비교까지 센다.
vi.mock("node:crypto", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:crypto")>();
  return { ...original, scrypt: vi.fn(original.scrypt) };
});

import { createRootApp } from "#api/_lib/hono/root.js";
import { auth } from "#api/_routes/auth/app.js";

const app = createRootApp().route("/api/auth", auth);

async function post(path: string, body: unknown) {
  const response = await app.request(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.50",
    },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    cacheControl: response.headers.get("cache-control"),
  };
}

const tryLogin = (password: string, identifier = LOGIN_ID) =>
  post("/api/auth/login", { identifier, password });

const ends = () =>
  state.rpc.mock.calls
    .filter((call) => call[0] === "fn_login_lock_end")
    .map((call) => (call[1] as { p_outcome: string }).p_outcome);

let tempHash = "";
beforeAll(async () => {
  tempHash = await hashTempPassword(TEMP);
});

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.SUPABASE_URL = "http://127.0.0.1:54421";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  state.row = {
    profile_id: "p1",
    temp_password_hash: tempHash,
    temp_expires_at: new Date(Date.now() + DAY).toISOString(),
  };
  state.readError = null;
  state.authPassword = "nobody-knows";
  state.attemptNo = 1;
  state.retryAfter = 0;
  state.outcome = "proceed";
  state.rpcErrors = {};
  state.updateUser.mockImplementation(
    async (_id: string, { password }: { password: string }) => {
      state.authPassword = password;
      return { data: {}, error: null };
    },
  );
  state.signIn.mockImplementation(
    async ({ email, password }: { email: string; password: string }) =>
      email === EMAIL && password === state.authPassword
        ? {
            data: {
              user: { id: "p1" },
              session: {
                access_token: "at",
                refresh_token: "rt",
                expires_at: 1234,
              },
            },
            error: null,
          }
        : ({
            data: { user: null, session: null },
            error: { status: 400, code: "invalid_credentials" },
          } satisfies Failure),
  );
});

describe("POST /api/auth/login 의 임시 비밀번호", () => {
  test("맞는 임시 비밀번호는 403 FIRST_LOGIN_REQUIRED 이고 이번 시도를 취소한다", async () => {
    const r = await tryLogin(TEMP);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FIRST_LOGIN_REQUIRED" });
    expect(ends()).toEqual(["error"]);
    expect(JSON.stringify(r.body)).not.toContain(TEMP);
  });
});

describe("POST /api/auth/login 의 그 밖의 경우", () => {
  test("다섯 번째에 맞아도 잠금이 아니라 403 이고 그 번호로 취소한다", async () => {
    state.attemptNo = 5;
    state.retryAfter = 600;

    const r = await tryLogin(TEMP);

    expect(r.status).toBe(403);
    expect(state.rpc).toHaveBeenLastCalledWith(
      "fn_login_lock_end",
      expect.objectContaining({ p_outcome: "error", p_attempt_no: 5 }),
    );
  });

  test("맞지만 기한이 지났으면 403 TEMP_PASSWORD_EXPIRED 이고 세지 않는다", async () => {
    if (state.row) state.row.temp_expires_at = new Date(0).toISOString();

    const r = await tryLogin(TEMP);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "TEMP_PASSWORD_EXPIRED",
      detail: "임시 비밀번호가 만료되었어요. 위닝에듀에 다시 요청해 주세요.",
    });
    expect(ends()).toEqual(["error"]);
  });

  test("틀리면 401 이고 센다", async () => {
    const r = await tryLogin("Wrong234!a");

    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ code: "INVALID" });
    expect(ends()).toEqual(["invalid"]);
  });

  test("이미 새 비밀번호를 정한 계정은 옛 임시 비밀번호에 401 이다", async () => {
    if (state.row) state.row.temp_password_hash = null;

    const r = await tryLogin(TEMP);

    expect(r.status).toBe(401);
    expect(ends()).toEqual(["invalid"]);
  });

  test("표를 읽지 못하면 503 RETRY 이고 세지 않는다", async () => {
    state.readError = { code: "XX000" };

    const r = await tryLogin(TEMP);

    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ code: "RETRY" });
    expect(ends()).toEqual(["error"]);
  });

  test("성공하는 로그인은 issued_accounts 를 읽지 않는다", async () => {
    state.authPassword = "Mine2345!";

    const r = await tryLogin("Mine2345!");

    expect(r.status).toBe(200);
    expect(state.read).not.toHaveBeenCalled();
  });

  test.each([
    ["살아 있는 해시가 없는 발급 모양 아이디", "wp27ZZZZ", 1],
    ["발급 모양이 아닌 아이디", "kim01", 0],
    ["이메일", "parent@example.com", 0],
  ])("%s: 401", async (_name, identifier, reads) => {
    state.row = null;

    const r = await tryLogin(TEMP, identifier);

    expect(r.status).toBe(401);
    expect(state.read).toHaveBeenCalledTimes(reads);
    expect(vi.mocked(scrypt)).toHaveBeenCalledTimes(reads);
  });
});

const NEW = "Fresh2345x";

const firstLogin = (
  password = NEW,
  { identifier = LOGIN_ID, tempPassword = TEMP } = {},
) => post("/api/auth/first-login", { identifier, tempPassword, password });

const rpcNames = () => state.rpc.mock.calls.map((call) => call[0]);

describe("POST /api/auth/first-login", () => {
  test("자리를 잡고 비밀번호를 바꾼 뒤 로그인과 같은 모양의 세션을 준다", async () => {
    const r = await firstLogin();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      session: { access_token: "at", refresh_token: "rt", expires_at: 1234 },
      mustChangePassword: false,
      isTeacher: false,
    });
    expect(r.cacheControl).toBe("no-store");
    expect(state.rpc).toHaveBeenCalledWith("fn_first_password_claim", {
      p_profile_id: "p1",
      p_temp_hash: tempHash,
    });
    expect(state.updateUser).toHaveBeenCalledExactlyOnceWith("p1", {
      password: NEW,
    });
    expect(state.row?.temp_password_hash).toBeNull();
    expect(ends()).toEqual(["error"]);
  });

  test.each([
    ["PASSWORD_TOO_SHORT", "Ab12345"],
    ["PASSWORD_NO_LETTER", "12345678"],
    ["PASSWORD_NO_DIGIT", "abcdefgh"],
    ["PASSWORD_TOO_LONG", `a1${"x".repeat(71)}`],
    ["PASSWORD_TOO_LONG", `a1${"가".repeat(24)}`],
    ["PASSWORD_SAME_AS_TEMP", TEMP],
  ])("%s 는 자리를 잡기 전에 400 이고 세지 않는다", async (code, password) => {
    const r = await firstLogin(password);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code });
    expect(rpcNames()).not.toContain("fn_first_password_claim");
    expect(state.updateUser).not.toHaveBeenCalled();
    expect(ends()).toEqual(["error"]);
    expect(JSON.stringify(r.body)).not.toContain(password);
  });

  test("모르는 아이디, 선생님 아이디, 일반 회원 이메일, 틀린 임시 비밀번호는 같은 401 이고 센다", async () => {
    const results = [
      await firstLogin(NEW, { identifier: "wp27ZZZZ" }),
      await firstLogin(NEW, { identifier: "ABCDEFGH234567" }),
      await firstLogin(NEW, { identifier: "parent@example.com" }),
      await firstLogin(NEW, { tempPassword: "Wrong234!a" }),
    ];

    for (const r of results) {
      expect(r.status).toBe(401);
      expect(r.body).toEqual(results[0]?.body);
    }
    expect(ends()).toEqual(["invalid", "invalid", "invalid", "invalid"]);
    expect(vi.mocked(scrypt)).toHaveBeenCalledTimes(4);
    expect(state.updateUser).not.toHaveBeenCalled();
  });

  test("만료된 임시 비밀번호는 403 TEMP_PASSWORD_EXPIRED 이고 세지 않는다", async () => {
    if (state.row) state.row.temp_expires_at = new Date(0).toISOString();

    const r = await firstLogin();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "TEMP_PASSWORD_EXPIRED" });
    expect(ends()).toEqual(["error"]);
    expect(state.updateUser).not.toHaveBeenCalled();
  });

  test("잠금 중이면 429 LOCKED 이고 표를 읽지 않는다", async () => {
    state.outcome = "locked";
    state.retryAfter = 120;

    const r = await firstLogin();

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ code: "LOCKED" });
    expect(state.read).not.toHaveBeenCalled();
  });

  test("표를 읽지 못하면 503 RETRY 이고 세지 않는다", async () => {
    state.readError = { code: "XX000" };

    const r = await firstLogin();

    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ code: "RETRY" });
    expect(ends()).toEqual(["error"]);
    expect(state.updateUser).not.toHaveBeenCalled();
  });

  test("IP 당 10분에 60회까지 세고 넘으면 429 이며 계정을 보지 않는다", async () => {
    state.rpcErrors = { fn_take_ip_attempt: { code: "WC109" } };

    const r = await firstLogin();

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      detail: "요청이 너무 많아요. 10분 뒤에 다시 시도해 주세요.",
    });
    expect(state.rpc.mock.calls).toEqual([
      [
        "fn_take_ip_attempt",
        {
          p_scope: "first-login",
          p_ip: "203.0.113.50",
          p_max: 60,
          p_window_seconds: 600,
        },
      ],
    ]);
    expect(state.read).not.toHaveBeenCalled();
    expect(vi.mocked(scrypt)).not.toHaveBeenCalled();
  });

  test("한도를 세지 못하면 500 이고 계정을 보지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.rpcErrors = { fn_take_ip_attempt: { code: "XX000" } };

    const r = await firstLogin();

    expect(r.status).toBe(500);
    expect(rpcNames()).toEqual(["fn_take_ip_attempt"]);
  });

  test("GET 은 405 다", async () => {
    const response = await app.request("/api/auth/first-login");

    expect(response.status).toBe(405);
  });
});

/** Auth 비밀번호 교체 한 번을 원하는 결과로 바꾼다. applied 면 바꾼 뒤에 답만 잃은 경우다. */
function updateAnswers(error: unknown, { applied = false } = {}) {
  state.updateUser.mockImplementationOnce(
    async (_id: string, { password }: { password: string }) => {
      if (applied) state.authPassword = password;
      return { data: { user: null }, error };
    },
  );
}

/** 교체가 끝난 직후 다시 발급이 끼어든다(DB 새 해시 커밋). */
function reissuedDuringUpdate() {
  state.updateUser.mockImplementationOnce(
    async (_id: string, { password }: { password: string }) => {
      state.authPassword = password;
      if (state.row) state.row.temp_password_hash = "scrypt$reissued";
      return { data: {}, error: null };
    },
  );
}

describe("POST /api/auth/first-login 의 선점과 Auth 실패", () => {
  test("자리를 못 잡으면 409 FIRST_LOGIN_RETRY 이고 Auth 를 건드리지 않는다", async () => {
    // 견준 뒤 자리를 잡기 전에 다시 발급이 끼어들었다.
    state.rpc.mockImplementation((name: string) => {
      if (name === "fn_first_password_claim" && state.row) {
        state.row.temp_password_hash = "scrypt$reissued";
      }
    });

    const r = await firstLogin();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "FIRST_LOGIN_RETRY" });
    expect(state.updateUser).not.toHaveBeenCalled();
    expect(state.signIn).not.toHaveBeenCalled();
    state.rpc.mockReset();
  });

  test("자리 잡기가 오류면 503 RETRY 이고 Auth 를 건드리지 않는다", async () => {
    state.rpcErrors = { fn_first_password_claim: { code: "XX000" } };

    const r = await firstLogin();

    expect(r.status).toBe(503);
    expect(state.updateUser).not.toHaveBeenCalled();
  });

  test.each([
    [
      "유출된 비밀번호",
      { status: 422, code: "weak_password", reasons: ["pwned"] },
      400,
      "PASSWORD_PWNED",
    ],
    ["그 밖의 4xx", { status: 422, code: "validation_failed" }, 503, "RETRY"],
    ["429", { status: 429, code: "over_request_rate_limit" }, 503, "RETRY"],
  ])(
    "Auth 가 분명히 거절하면(%s) 해시를 되돌려 같은 임시 비밀번호로 다시 할 수 있다",
    async (_name, error, status, code) => {
      updateAnswers(error);

      const r = await firstLogin();

      expect(r.status).toBe(status);
      expect(r.body).toMatchObject({ code });
      expect(state.row?.temp_password_hash).toBe(tempHash);
      expect(state.signIn).not.toHaveBeenCalled();
      expect((await firstLogin()).status).toBe(200);
    },
  );

  test("되돌릴 때 해시와 함께 읽은 기한을 마이크로초까지 그대로 넘긴다", async () => {
    const expiresAt = "2099-01-01T00:00:00.123456+00:00";
    if (state.row) state.row.temp_expires_at = expiresAt;
    updateAnswers({ status: 422, code: "validation_failed" });

    await firstLogin();

    expect(state.rpc).toHaveBeenCalledWith("fn_first_password_restore", {
      p_profile_id: "p1",
      p_temp_hash: tempHash,
      p_temp_expires_at: expiresAt,
    });
  });

  test("그사이 다시 발급되고 새 해시까지 쓰였으면 옛 해시를 되살리지 않는다", async () => {
    state.updateUser.mockImplementationOnce(async () => {
      if (state.row) {
        state.row.temp_password_hash = null;
        state.row.temp_expires_at = "2099-02-02T00:00:00.000001+00:00";
      }
      return { data: {}, error: { status: 422, code: "validation_failed" } };
    });

    await firstLogin();

    expect(state.row?.temp_password_hash).toBeNull();
  });

  test("되돌리기마저 실패하면 409 REISSUE_NEEDED 다", async () => {
    updateAnswers({ status: 422, code: "validation_failed" });
    state.rpcErrors = { fn_first_password_restore: { code: "XX000" } };

    const r = await firstLogin();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REISSUE_NEEDED" });
  });

  test.each([
    ["5xx", { status: 502 }],
    ["네트워크 오류", { status: 0, name: "AuthRetryableFetchError" }],
    ["요청 시간 초과", { status: 408 }],
    ["상태 없음", { name: "AuthUnknownError" }],
  ])(
    "답이 분명하지 않고(%s) 바뀌어 있으면 로그인해 세션을 준다",
    async (_name, error) => {
      updateAnswers(error, { applied: true });

      const r = await firstLogin();

      expect(r.status).toBe(200);
      expect(rpcNames()).not.toContain("fn_first_password_restore");
    },
  );

  test("답이 없고 로그인도 안 되면 409 REISSUE_NEEDED 이고 임시 비밀번호를 되살리지 않는다", async () => {
    state.updateUser.mockRejectedValueOnce(new Error("timeout"));

    const r = await firstLogin();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REISSUE_NEEDED" });
    expect(state.row?.temp_password_hash).toBeNull();
    expect(rpcNames()).not.toContain("fn_first_password_restore");
    expect((await tryLogin(TEMP)).status).toBe(401);
  });

  test("다시 발급 뒤 주인이 비밀번호를 정해 해시가 비었어도 늦게 도착한 교체는 덮는다", async () => {
    state.updateUser.mockImplementationOnce(
      async (_id: string, { password }: { password: string }) => {
        state.authPassword = password;
        if (state.row) {
          state.row.temp_password_hash = null;
          state.row.temp_expires_at = "2099-03-03T00:00:00.000001+00:00";
        }
        return { data: {}, error: null };
      },
    );

    const r = await firstLogin();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "FIRST_LOGIN_RETRY" });
    expect(state.authPassword).not.toBe(NEW);
    expect(state.signIn).not.toHaveBeenCalled();
  });

  test("그사이 다시 발급됐으면 Auth 비밀번호를 무작위 값으로 바꾸고 409 FIRST_LOGIN_RETRY 다", async () => {
    reissuedDuringUpdate();

    const r = await firstLogin();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "FIRST_LOGIN_RETRY" });
    expect(state.authPassword).not.toBe(NEW);
    expect(state.authPassword.length).toBeGreaterThanOrEqual(32);
    expect(state.authPassword.length).toBeLessThanOrEqual(72);
    expect(state.signIn).not.toHaveBeenCalled();
    expect((await tryLogin(NEW)).status).toBe(401);
    expect((await tryLogin(TEMP)).status).toBe(401);
  });

  test("다시 읽기가 실패하면 확인할 수 없으므로 무작위 값으로 바꾸고 REISSUE_NEEDED 다", async () => {
    state.updateUser.mockImplementationOnce(
      async (_id: string, { password }: { password: string }) => {
        state.authPassword = password;
        state.readError = { code: "XX000" };
        return { data: {}, error: null };
      },
    );

    const r = await firstLogin();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REISSUE_NEEDED" });
    expect(state.authPassword).not.toBe(NEW);
    expect(state.signIn).not.toHaveBeenCalled();
  });

  test("무작위 값으로 바꾸지 못하면 409 REISSUE_NEEDED 다", async () => {
    reissuedDuringUpdate();
    state.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { status: 500 },
    });

    const r = await firstLogin();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REISSUE_NEEDED" });
    expect(state.signIn).not.toHaveBeenCalled();
  });

  test.each([
    [
      "오류 응답",
      () =>
        state.signIn.mockResolvedValueOnce({
          data: { user: null, session: null },
          error: { status: 500 },
        }),
    ],
    ["예외", () => state.signIn.mockRejectedValueOnce(new Error("network"))],
  ])(
    "마지막 로그인만 실패하면(%s) 409 PASSWORD_SET_SIGN_IN 이다",
    async (_name, arrange) => {
      arrange();

      const r = await firstLogin();

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: "PASSWORD_SET_SIGN_IN" });
      expect(state.authPassword).toBe(NEW);
    },
  );

  test("다른 비밀번호로 두 번 보내면 자리를 잡은 요청의 비밀번호만 남고 그 요청이 세션을 받는다", async () => {
    const passwords = ["First2345x", "Second234x"];

    const results = await Promise.all(passwords.map((p) => firstLogin(p)));

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results.findIndex((r) => r.status === 200);
    expect(results[1 - winner]?.body).toMatchObject({
      code: "FIRST_LOGIN_RETRY",
    });
    expect(state.updateUser).toHaveBeenCalledTimes(1);
    expect(state.authPassword).toBe(passwords[winner]);
  });

  test("어떤 실패도 비밀번호와 해시를 로그나 응답에 남기지 않는다", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );

    updateAnswers({ status: 422, message: NEW });
    const rejected = await firstLogin();
    state.updateUser.mockRejectedValueOnce(new Error(`failed ${NEW}`));
    const unknown = await firstLogin();

    const output = JSON.stringify([
      spies.flatMap((spy) => spy.mock.calls.map((call) => call.map(String))),
      rejected.body,
      unknown.body,
    ]);
    for (const secret of [NEW, TEMP, tempHash]) {
      expect(output).not.toContain(secret);
    }
    for (const spy of spies) spy.mockRestore();
  });
});
