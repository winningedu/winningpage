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
          const empty = row !== null && row.temp_password_hash === null;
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

  test("GET 은 405 다", async () => {
    const response = await app.request("/api/auth/first-login");

    expect(response.status).toBe(405);
  });
});
