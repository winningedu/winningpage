// GET /api/mypage/header-profile: 헤더 이름 칩용 프로필. id, 이메일, 사용자명 순으로 읽고 이름이 있는 첫 행을 돌려준다(호출자 토큰의 클라이언트, profiles RLS 범위).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GOOD_TOKEN, ME } from "../../_lib/mypage/mypage.testkit.js";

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

vi.mock("../../_lib/supabaseAdmin.js", () => ({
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

vi.mock("../../_lib/supabaseUser.js", () => ({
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

import { createRootApp } from "../../_lib/hono/root.js";
import { headerProfile } from "./header-profile.js";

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

  test("id 행에 이름이 없으면 이메일(공백 제거, 소문자), 사용자명 순으로 이름이 있는 행을 찾는다", async () => {
    state.results.id = { data: row(null), error: null };
    state.results.email = { data: row(null), error: null };
    state.results.username = { data: row("이름있음"), error: null };

    const r = await call();

    expect(r.body).toEqual({ profile: row("이름있음") });
    expect(state.queries.map((q) => [q.column, q.value])).toEqual([
      ["id", ME],
      ["email", "kim.student@example.com"],
      ["username", "Kim.Student"],
    ]);
  });

  test("이름이 있는 행이 없으면 id, 이메일, 사용자명 순서로 처음 찾은 행을 돌려준다", async () => {
    state.results.email = { data: row(null, { role: "admin" }), error: null };

    const r = await call();

    expect(r.body).toEqual({ profile: row(null, { role: "admin" }) });
  });

  test("한 단계의 읽기 오류는 건너뛰고 다음 단계로 간다", async () => {
    state.results.id = { data: null, error: new Error("boom") };
    state.results.email = { data: row("김학생"), error: null };

    const r = await call();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ profile: row("김학생") });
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
