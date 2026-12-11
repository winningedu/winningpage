// GET /api/session-check: 킥 판정(classifyAuthError)과 최근 접속, 15분 칸 로그인 기록.
//
// ⚠️ classifyAuthError 는 손으로 만든 AuthApiError 가 아니라 진짜 GoTrueClient 의 `auth.getUser(jwt)` 를 태워 나온 에러로 검증한다.
// auth-js 의 handleError 는 GoTrue REST 의 error_code:"session_not_found" 를 AuthApiError 가 아니라 AuthSessionMissingError 로
// 재포장해 던지므로, 손으로 만든 값은 실제 코드 경로에서 나오지 않는다(session-check.ts 의 classifyAuthError 주석 참고).

import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// 핸들러 테스트용 admin 가짜: auth.getUser, profiles 의 조건부 update, profile_login_slots 의 upsert 만 흉내 낸다.
const fake = vi.hoisted(() => ({
  getUser: null as unknown as () => Promise<unknown>,
  profiles: [] as { id: string; last_seen_at: string | null }[],
  writes: [] as { id: string; at: string }[],
  updateError: null as null | { message: string },
  updateThrows: false,
  loginSlots: [] as { profile_id: string; slot_start: string }[],
  loginError: null as null | { message: string },
  loginThrows: false,
  // 시작 순서와, 두 기록을 붙잡아 두는 관문(null 이면 바로 진행한다).
  calls: [] as string[],
  updateGate: null as null | Promise<void>,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: { getUser: () => fake.getUser() },
    from: (table: string) => ({
      // 기본 키 (profile_id, slot_start) 를 흉내 낸다: ignoreDuplicates 면 on conflict do nothing, 아니면 23505.
      upsert: async (
        row: { profile_id: string; slot_start: string },
        options: { onConflict?: string; ignoreDuplicates?: boolean },
      ) => {
        expect(table).toBe("profile_login_slots");
        fake.calls.push("upsert");
        if (fake.loginThrows) throw new Error("db down");
        if (fake.loginError) return { error: fake.loginError };
        expect(options.onConflict).toBe("profile_id,slot_start");
        const exists = fake.loginSlots.some(
          (r) =>
            r.profile_id === row.profile_id && r.slot_start === row.slot_start,
        );
        if (exists && !options.ignoreDuplicates) {
          return { error: { message: "duplicate key", code: "23505" } };
        }
        if (!exists) fake.loginSlots.push({ ...row });
        return { error: null };
      },
      update: (patch: { last_seen_at: string }) => ({
        eq: (_col: string, id: string) => ({
          // or("last_seen_at.is.null,last_seen_at.lt.<cutoff>")
          or: async (expr: string) => {
            expect(table).toBe("profiles");
            fake.calls.push("update");
            await fake.updateGate;
            if (fake.updateThrows) throw new Error("db down");
            if (fake.updateError) return { error: fake.updateError };
            const cutoff = expr.split("last_seen_at.lt.")[1] as string;
            const row = fake.profiles.find((r) => r.id === id);
            if (
              row &&
              (row.last_seen_at === null || row.last_seen_at < cutoff)
            ) {
              row.last_seen_at = patch.last_seen_at;
              fake.writes.push({ id, at: patch.last_seen_at });
            }
            return { error: null };
          },
        }),
      }),
    }),
  }),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import {
  classifyAuthError,
  sessionCheck,
} from "#api/_routes/account/session-check.js";

const SESSION_REVOKED_CODE = "SESSION_REVOKED";
const UNAUTHENTICATED_CODE = "UNAUTHENTICATED";

const app = createRootApp().route("/api/session-check", sessionCheck);
const check = async (
  headers: Record<string, string> = { authorization: "Bearer t" },
) => app.request("/api/session-check", { headers });

const TEST_URL = "https://test-project.supabase.co";
const TEST_KEY = "test-service-role-key";
const TEST_TOKEN = "test-jwt-token";

function createClientWithFetch(fetchStub: typeof fetch) {
  return createClient(TEST_URL, TEST_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub },
  });
}

/** session-check.ts 의 `supabaseAdmin.auth.getUser(token)` 과 정확히 같은 호출을 태워 { error } 만 뽑아 돌려준다. */
async function getUserError(fetchStub: typeof fetch) {
  const client = createClientWithFetch(fetchStub);
  const { error } = await client.auth.getUser(TEST_TOKEN);
  return error;
}

function resetFake() {
  fake.profiles = [{ id: "u1", last_seen_at: null }];
  fake.writes = [];
  fake.updateError = null;
  fake.updateThrows = false;
  fake.loginSlots = [];
  fake.loginError = null;
  fake.loginThrows = false;
  fake.calls = [];
  fake.updateGate = null;
  fake.getUser = async () => ({ data: { user: { id: "u1" } }, error: null });
}

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("classifyAuthError: 실제 auth.getUser(jwt) 경로", () => {
  test("GoTrue 가 error_code:session_not_found 를 응답하면 SESSION_REVOKED 로 분류한다", async () => {
    const fetchStub = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error_code: "session_not_found",
            msg: "Session from session_id claim in JWT does not exist",
          }),
          { status: 403 },
        ),
    ) as unknown as typeof fetch;

    const error = await getUserError(fetchStub);
    expect(classifyAuthError(error)).toBe(SESSION_REVOKED_CODE);
  });

  test("session_not_found 외 다른 GoTrue 401(예: 만료 JWT)은 UNAUTHENTICATED 로 분류한다", async () => {
    const fetchStub = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error_code: "bad_jwt", msg: "invalid JWT" }),
          { status: 401 },
        ),
    ) as unknown as typeof fetch;

    const error = await getUserError(fetchStub);
    expect(classifyAuthError(error)).toBe(UNAUTHENTICATED_CODE);
  });

  test("네트워크 오류(fetch 자체가 실패)는 UNAUTHENTICATED 로 분류한다", async () => {
    const fetchStub = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;

    const error = await getUserError(fetchStub);
    expect(classifyAuthError(error)).toBe(UNAUTHENTICATED_CODE);
  });

  test("에러가 null/undefined(토큰 없음 등)여도 UNAUTHENTICATED 로 분류한다", () => {
    expect(classifyAuthError(null)).toBe(UNAUTHENTICATED_CODE);
    expect(classifyAuthError(undefined)).toBe(UNAUTHENTICATED_CODE);
  });
});

describe("GET /api/session-check: 판정", () => {
  test("유효한 토큰이면 200 이고 no-store 를 싣는다(ok 필드는 없다)", async () => {
    const res = await check();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({});
  });

  test("토큰이 없으면 401 UNAUTHENTICATED 이고 getUser 를 부르지 않는다", async () => {
    const getUser = vi.fn(fake.getUser);
    fake.getUser = getUser;

    const res = await check({});

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({
      status: 401,
      detail: "로그인이 필요합니다.",
      code: UNAUTHENTICATED_CODE,
    });
    expect(getUser).not.toHaveBeenCalled();
  });

  test("폐기된 세션은 401 SESSION_REVOKED 이고 아무것도 적지 않는다", async () => {
    const { AuthSessionMissingError } = await import("@supabase/supabase-js");
    fake.getUser = async () => ({
      data: { user: null },
      error: new AuthSessionMissingError(),
    });

    const res = await check();

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      detail: "다른 기기에서 로그인되어 이 세션은 종료되었습니다.",
      code: SESSION_REVOKED_CODE,
    });
    expect(fake.writes).toHaveLength(0);
    expect(fake.loginSlots).toHaveLength(0);
  });

  test("그 밖의 인증 실패는 401 UNAUTHENTICATED 이다", async () => {
    fake.getUser = async () => ({
      data: { user: null },
      error: { message: "bad jwt" },
    });

    const res = await check();

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      detail: "로그인이 필요합니다.",
      code: UNAUTHENTICATED_CODE,
    });
  });

  test("GET 이 아니면 405 이고 Allow 를 싣는다", async () => {
    const res = await app.request("/api/session-check", { method: "POST" });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});

describe("GET /api/session-check: 최근 접속 기록", () => {
  const NOW = new Date("2026-11-09T12:00:00+09:00");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  test("유효한 토큰이면 그 사용자의 last_seen_at 을 지금으로 적는다", async () => {
    const res = await check();

    expect(res.status).toBe(200);
    expect(fake.profiles[0]?.last_seen_at).toBe(NOW.toISOString());
  });

  test("30분 안의 두 번째 호출은 다시 적지 않고, 30분이 지나면 다시 적는다", async () => {
    await check();
    vi.setSystemTime(new Date(NOW.getTime() + 29 * 60 * 1000));
    await check();
    expect(fake.writes).toHaveLength(1);

    vi.setSystemTime(new Date(NOW.getTime() + 31 * 60 * 1000));
    await check();
    expect(fake.writes).toHaveLength(2);
  });

  test("기록에 실패해도 응답은 200 그대로다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    fake.updateError = { message: "boom" };
    const failed = await check();
    expect(failed.status).toBe(200);
    expect(await failed.json()).toEqual({});

    fake.updateError = null;
    fake.updateThrows = true;
    const thrown = await check();
    expect(thrown.status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("GET /api/session-check: 15분 칸 로그인 기록", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));

  test("지금이 속한 15분 칸 한 줄을 남기고, 같은 칸에서 다시 불러도 한 줄이다", async () => {
    vi.setSystemTime(new Date("2026-11-22T15:31:10Z"));
    const res = await check();
    vi.setSystemTime(new Date("2026-11-22T15:44:59Z"));
    await check();

    expect(res.status).toBe(200);
    expect(fake.loginSlots).toEqual([
      { profile_id: "u1", slot_start: "2026-11-22T15:30:00.000Z" },
    ]);
  });

  test("다음 칸에 들어서면 한 줄을 더 남긴다(last_seen_at 30분 간격과 따로)", async () => {
    vi.setSystemTime(new Date("2026-11-22T15:44:00Z"));
    await check();
    vi.setSystemTime(new Date("2026-11-22T15:46:00Z"));
    await check();

    expect(fake.writes).toHaveLength(1);
    expect(fake.loginSlots.map((r) => r.slot_start)).toEqual([
      "2026-11-22T15:30:00.000Z",
      "2026-11-22T15:45:00.000Z",
    ]);
  });

  test("로그인 기록에 실패해도 응답은 200 이고 last_seen_at 은 적힌다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.setSystemTime(new Date("2026-11-09T12:00:00+09:00"));

    fake.loginError = { message: "boom" };
    const failed = await check();
    expect(failed.status).toBe(200);
    expect(fake.writes).toHaveLength(1);

    fake.loginError = null;
    fake.loginThrows = true;
    const thrown = await check();
    expect(thrown.status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("GET /api/session-check: 두 기록은 함께 시작한다", () => {
  test("last_seen_at 갱신이 끝나기 전에 로그인 칸 기록이 시작되고, 응답은 둘이 끝난 뒤 나간다", async () => {
    let release: () => void = () => {};
    fake.updateGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    let responded = false;
    const pending = check().then((res) => {
      responded = true;
      return res;
    });

    await vi.waitFor(() => expect(fake.calls).toEqual(["update", "upsert"]));
    expect(responded).toBe(false);

    release();
    const res = await pending;
    expect(res.status).toBe(200);
  });
});
