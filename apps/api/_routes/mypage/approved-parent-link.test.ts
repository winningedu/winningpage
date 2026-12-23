// GET /api/mypage/approved-parent-link: 학생의 승인된 학부모 연결 한 건. 호출자 토큰의 클라이언트로 읽어 parent_child_links RLS("parent_child_links party read")가 판정한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GOOD_TOKEN } from "#api/_lib/mypage/mypage.testkit.js";

interface Query {
  token: string;
  table: string;
  chain: [method: string, args: unknown[]][];
}

const state = vi.hoisted(() => ({
  queries: [] as Query[],
  result: { data: null, error: null } as {
    data: Record<string, unknown> | null;
    error: Error | null;
  },
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async (token: string) =>
        token === "good-token"
          ? { data: { user: { id: "me" } }, error: null }
          : { data: { user: null }, error: { message: "bad" } },
    },
  }),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => ({
    from: (table: string) => {
      const query: Query = { token, table, chain: [] };
      state.queries.push(query);
      const builder = {
        select: (...args: unknown[]) => {
          query.chain.push(["select", args]);
          return builder;
        },
        eq: (...args: unknown[]) => {
          query.chain.push(["eq", args]);
          return builder;
        },
        limit: (...args: unknown[]) => {
          query.chain.push(["limit", args]);
          return builder;
        },
        maybeSingle: async () => {
          query.chain.push(["maybeSingle", []]);
          return state.result;
        },
      };
      return builder;
    },
  }),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { approvedParentLink } from "#api/_routes/mypage/approved-parent-link.js";

const app = createRootApp().route(
  "/api/mypage/approved-parent-link",
  approvedParentLink,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };
const STUDENT = "3f2a9c1e-5b7d-4e8a-9c3b-1a2b3c4d5e6f";

const call = async (
  query = `?student_id=${STUDENT}`,
  method = "GET",
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request(`/api/mypage/approved-parent-link${query}`, {
    method,
    headers,
  });
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  state.queries = [];
  state.result = { data: null, error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/mypage/approved-parent-link", () => {
  test("토큰이 없으면 401 이고 아무것도 읽지 않는다", async () => {
    const r = await call(undefined, "GET", {});

    expect(r.status).toBe(401);
    expect(state.queries).toEqual([]);
  });

  test("student_id 가 uuid 가 아니면 400 이다", async () => {
    const r = await call("?student_id=abc");

    expect(r.status).toBe(400);
    expect(state.queries).toEqual([]);
  });

  test("승인된 연결 한 건의 id 와 parent_id 를 호출자 토큰의 클라이언트로 읽는다", async () => {
    state.result = {
      data: { id: "link-1", parent_id: "parent-1" },
      error: null,
    };

    const r = await call();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ link: { id: "link-1", parent_id: "parent-1" } });
    expect(state.queries).toEqual([
      {
        token: GOOD_TOKEN,
        table: "parent_child_links",
        chain: [
          ["select", ["id, parent_id"]],
          ["eq", ["student_id", STUDENT]],
          ["eq", ["status", "approved"]],
          ["limit", [1]],
          ["maybeSingle", []],
        ],
      },
    ]);
  });

  test("연결이 없으면 link 는 null 이다(RLS 로 보이지 않는 남의 학생도 같다)", async () => {
    const r = await call();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ link: null });
  });

  test("읽기 오류는 500 이다", async () => {
    state.result = { data: null, error: new Error("boom") };

    const r = await call();

    expect(r.status).toBe(500);
  });

  test("GET 외 메서드는 405 다", async () => {
    const r = await call(undefined, "POST");

    expect(r.status).toBe(405);
  });
});
