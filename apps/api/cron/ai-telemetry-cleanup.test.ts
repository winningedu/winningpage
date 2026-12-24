// GET /api/cron/ai-telemetry-cleanup: Hono 진입 파일의 응답 모양. 성공 바디에는 ok 가 없고 실패는 problem 이다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as string[],
  results: {} as Record<string, unknown>,
  dbCreated: 0,
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => {
    state.dbCreated += 1;
    return {
      from: (table: string) => ({
        delete: () => ({
          lt: () => ({
            select: async () => {
              state.calls.push(table);
              return state.results[table] ?? { data: [], error: null };
            },
          }),
        }),
      }),
    };
  },
}));

import handler from "#api/cron/ai-telemetry-cleanup.js";

async function get(init: { method?: string; authorization?: string } = {}) {
  return handler.fetch(
    new Request("https://example.test/api/cron/ai-telemetry-cleanup", {
      method: init.method ?? "GET",
      headers: { authorization: init.authorization ?? "Bearer cron-secret" },
    }),
  );
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  state.calls = [];
  state.results = {};
  state.dbCreated = 0;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/ai-telemetry-cleanup", () => {
  test("성공 바디는 ok 없이 cutoff 와 지운 건수다", async () => {
    state.results = {
      ai_model_calls: { data: [{ id: "a" }, { id: "b" }], error: null },
      ai_retrieval_events: { data: [{ id: "c" }], error: null },
    };
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      "cutoff",
      "deletedCalls",
      "deletedSearches",
    ]);
    expect(body.deletedCalls).toBe(2);
    expect(body.deletedSearches).toBe(1);
    expect(state.calls).toEqual(["ai_model_calls", "ai_retrieval_events"]);
  });

  test("틀린 Bearer 는 401 problem UNAUTHORIZED 이고 DB 를 만들지 않는다", async () => {
    const res = await get({ authorization: "Bearer nope" });
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect((await res.json()).code).toBe("UNAUTHORIZED");
    expect(state.dbCreated).toBe(0);
  });

  test("첫 삭제가 실패하면 500 problem 이고 두 번째는 부르지 않는다", async () => {
    state.results = {
      ai_model_calls: { data: null, error: new Error("boom") },
    };
    const res = await get();
    expect(res.status).toBe(500);
    expect((await res.json()).code).toBeTruthy();
    expect(state.calls).toEqual(["ai_model_calls"]);
  });

  test("HEAD 와 POST 는 405 다", async () => {
    expect((await get({ method: "HEAD" })).status).toBe(405);
    expect((await get({ method: "POST" })).status).toBe(405);
    expect(state.dbCreated).toBe(0);
  });
});
