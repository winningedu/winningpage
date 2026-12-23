// GET /api/mypage/header-profile: 헤더 이름 칩용 프로필. 토큰 사용자의 id 행 하나만 읽는다(호출자 토큰의 클라이언트, profiles RLS 범위).
// 이메일이나 사용자명으로 다른 행을 찾지 않는다. 관리자는 RLS 로 남의 행도 보여서, 그렇게 찾으면 다른 사람 이름이 헤더에 뜬다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GOOD_TOKEN, ME } from "#api/_lib/mypage/mypage.testkit.js";

interface Query {
  token: string;
  column: string;
  value: unknown;
}

const state = vi.hoisted(() => ({
  queries: [] as Query[],
  results: {} as Record<
    string,
    { data: Record<string, unknown> | null; error: Error | null }
  >,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async (token: string) =>
        token === "good-token"
          ? {
              data: { user: { id: "me", email: "Kim.Student@Example.com " } },
              error: null,
            }
          : { data: { user: null }, error: { message: "bad" } },
    },
  }),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => ({
    from: (table: string) => {
      expect(table).toBe("profiles");
      let column = "";
      let value: unknown;
      const builder = {
        select: () => builder,
        eq: (name: string, arg: unknown) => {
          column = name;
          value = arg;
          return builder;
        },
        maybeSingle: async () => {
          state.queries.push({ token, column, value });
          return state.results[column] ?? { data: null, error: null };
        },
      };
      return builder;
    },
  }),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { headerProfile } from "#api/_routes/mypage/header-profile.js";

const app = createRootApp().route("/api/mypage/header-profile", headerProfile);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method = "GET", headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/mypage/header-profile", {
    method,
    headers,
  });
  return { status: res.status, body: await res.json() };
};

const row = (name: string | null, extra: Record<string, unknown> = {}) => ({
  id: ME,
  name,
  email: "kim.student@example.com",
  username: "kim.student",
  member_type: "student",
  role: "user",
  ...extra,
});

beforeEach(() => {
  state.queries = [];
  state.results = {};
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/mypage/header-profile", () => {
  test("토큰이 없으면 401 이고 아무것도 읽지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(state.queries).toEqual([]);
  });

  test("id 행에 이름이 있으면 그 행만 읽고 돌려준다", async () => {
    state.results.id = { data: row("김학생"), error: null };

    const r = await call();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ profile: row("김학생") });
    expect(state.queries).toEqual([
      { token: GOOD_TOKEN, column: "id", value: ME },
    ]);
  });

  test("id 행에 이름이 없어도 이메일이나 사용자명으로 다른 행을 찾지 않는다", async () => {
    state.results.id = { data: row(null), error: null };
    state.results.email = {
      data: row("다른사람", { id: "other" }),
      error: null,
    };
    state.results.username = {
      data: row("다른사람", { id: "other" }),
      error: null,
    };

    const r = await call();

    expect(r.body).toEqual({ profile: row(null) });
    expect(state.queries.map((q) => q.column)).toEqual(["id"]);
  });

  test("id 행이 없으면 이메일로 찾은 행이 있어도 profile 은 null 이다", async () => {
    state.results.email = {
      data: row("다른사람", { id: "other" }),
      error: null,
    };

    const r = await call();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ profile: null });
    expect(state.queries.map((q) => q.column)).toEqual(["id"]);
  });

  test("id 읽기 오류는 다른 행으로 넘어가지 않고 500 이다", async () => {
    state.results.id = { data: null, error: new Error("boom") };
    state.results.email = { data: row("김학생"), error: null };

    const r = await call();

    expect(r.status).toBe(500);
    expect(state.queries.map((q) => q.column)).toEqual(["id"]);
  });

  test("어느 행도 없으면 profile 은 null 이다", async () => {
    const r = await call();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ profile: null });
  });

  test("GET 외 메서드는 405 다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
  });
});
