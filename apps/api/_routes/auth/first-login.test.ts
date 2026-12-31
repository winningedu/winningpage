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
  signIn: vi.fn(),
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
                outcome: "proceed",
                attempt_no: state.attemptNo,
                account_attempt_no: state.attemptNo,
                retry_after_s: state.retryAfter,
              },
            ],
            error: null,
          };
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
import { login } from "#api/_routes/auth/login.js";

const app = createRootApp().route("/api/auth/login", login);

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
