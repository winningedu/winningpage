// GET, POST /api/performance/cleanup-attachments 와 embed-session-vectors: Hono 진입 파일의 응답 모양.
// 인증 실패는 problem 401, 성공 바디에는 ok 가 없고, GET 과 POST 만 받으며 HEAD 는 상태를 바꾸기 전에 405 다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

interface QueryResult {
  data?: unknown;
  error?: unknown;
  count?: number | null;
}

const state = vi.hoisted(() => ({
  secret: "cron-secret" as string | undefined,
  dbCreated: 0,
  // 표마다 돌려줄 결과.
  results: {} as Record<string, QueryResult>,
  // 표마다 불린 체인 메서드와 인자.
  calls: [] as { table: string; method: string; args: unknown[] }[],
  embedFails: false,
  flushed: 0,
}));

function chain(table: string) {
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "then") {
          return (resolve: (v: unknown) => void) =>
            resolve({
              data: [],
              error: null,
              count: 0,
              ...state.results[table],
            });
        }
        return (...args: unknown[]) => {
          state.calls.push({ table, method: String(prop), args });
          return proxy;
        };
      },
    },
  );
  return proxy;
}

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  getEnv: (name: string) => (name === "CRON_SECRET" ? state.secret : "x"),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => {
    state.dbCreated += 1;
    return {
      from: (table: string) => chain(table),
      storage: { from: () => ({ remove: async () => ({ error: null }) }) },
    };
  },
}));
vi.mock("#api/_lib/performance/embeddings.js", () => ({
  getEmbeddingModel: () => "test-model",
  embedText: async () => {
    if (state.embedFails) throw new Error("임베딩 실패");
    return [0.1, 0.2];
  },
}));
vi.mock("#api/_lib/ai/telemetry/trace.js", () => ({
  createAiTrace: () => ({
    flush: async () => {
      state.flushed += 1;
    },
  }),
}));

import cleanupAttachments from "#api/performance/cleanup-attachments.js";
import embedSessionVectors from "#api/performance/embed-session-vectors.js";

const ENTRIES = {
  "/api/performance/cleanup-attachments": cleanupAttachments,
  "/api/performance/embed-session-vectors": embedSessionVectors,
} as const;

type CronPath = keyof typeof ENTRIES;
const PATHS = Object.keys(ENTRIES) as CronPath[];

async function call(
  path: CronPath,
  init: { method?: string; authorization?: string; query?: string } = {},
): Promise<Response> {
  return ENTRIES[path].fetch(
    new Request(`https://example.test${path}${init.query ?? ""}`, {
      method: init.method ?? "GET",
      headers: { authorization: init.authorization ?? "Bearer cron-secret" },
    }),
  );
}

beforeEach(() => {
  state.secret = "cron-secret";
  state.dbCreated = 0;
  state.results = {};
  state.calls = [];
  state.embedFails = false;
  state.flushed = 0;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe.each(PATHS)("%s 공통", (path) => {
  test("틀린 Bearer 는 401 problem UNAUTHORIZED 이고 DB 를 만들지 않는다", async () => {
    const res = await call(path, { authorization: "Bearer nope" });
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    const body = await res.json();
    expect(body.code).toBe("UNAUTHORIZED");
    expect(body.detail).toBe("인증이 필요합니다.");
    expect(state.dbCreated).toBe(0);
  });

  test("CRON_SECRET 이 없으면 401 이다", async () => {
    state.secret = undefined;
    expect((await call(path)).status).toBe(401);
    expect(state.dbCreated).toBe(0);
  });

  test("HEAD 는 인증과 DB 보다 먼저 405 이고 Allow 는 GET, HEAD, POST 다", async () => {
    const res = await call(path, { method: "HEAD" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, POST");
    expect(state.dbCreated).toBe(0);
  });

  test("PUT 은 405 다", async () => {
    const res = await call(path, { method: "PUT" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD, POST");
  });

  test("POST 도 GET 과 같은 인증으로 받는다", async () => {
    expect((await call(path, { method: "POST" })).status).toBe(200);
    expect(
      (await call(path, { method: "POST", authorization: "Bearer nope" }))
        .status,
    ).toBe(401);
  });
});

describe("cleanup-attachments", () => {
  const PATH = "/api/performance/cleanup-attachments";

  test("성공 바디는 ok 없이 스윕 결과다", async () => {
    const res = await call(PATH);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      "batchLimit",
      "maxCleanupAttempts",
      "orphan",
      "ranAt",
      "retention",
      "stuck",
    ]);
    expect(body.batchLimit).toBe(200);
    expect(body.stuck).toBe(0);
    expect(body.retention.retentionDays).toBe(90);
    expect(body.orphan.ttlHours).toBe(24);
  });

  test("?limit= 는 상한 500 으로 자르고 조회는 limit + 1 건을 뜬다", async () => {
    await call(PATH, { query: "?limit=9999" });
    const limits = state.calls
      .filter((c) => c.method === "limit")
      .map((c) => c.args[0]);
    expect(limits).toEqual([501, 501]);
  });

  test("대상 조회가 실패하면 500 problem 이고 문구는 그대로다", async () => {
    state.results = {
      performance_attachments: { data: null, error: { message: "boom" } },
    };
    const res = await call(PATH);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.detail).toBe("첨부 정리에 실패했습니다.");
    expect(body.code).toBeTruthy();
  });
});

describe("embed-session-vectors", () => {
  const PATH = "/api/performance/embed-session-vectors";

  test("대상이 없으면 성공 바디는 ok 없이 0 건이다", async () => {
    const res = await call(PATH);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      "batchLimit",
      "embedded",
      "failed",
      "ranAt",
      "results",
      "scanned",
    ]);
    expect(body).toMatchObject({
      batchLimit: 30,
      scanned: 0,
      embedded: 0,
      failed: 0,
      results: [],
    });
    expect(state.flushed).toBe(1);
  });

  test("pending 행을 임베딩하고 결과를 돌려준다", async () => {
    state.results = {
      performance_session_vectors: {
        data: [{ session_id: "s1", search_text: "본문" }],
        error: null,
      },
    };
    const body = await (await call(PATH)).json();
    expect(body.embedded).toBe(1);
    expect(body.failed).toBe(0);
    expect(body.results).toEqual([
      { session_id: "s1", status: "embedded", embedding_model: "test-model" },
    ]);
  });

  test("한 행이 실패해도 배치는 이어지고 200 으로 실패 수를 알린다", async () => {
    state.embedFails = true;
    state.results = {
      performance_session_vectors: {
        data: [{ session_id: "s1", search_text: "본문" }],
        error: null,
      },
    };
    const res = await call(PATH);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.failed).toBe(1);
    expect(body.results).toEqual([
      { session_id: "s1", status: "error", reason: "임베딩 실패" },
    ]);
  });

  test("?limit= 는 1 이상 50 이하로 자른다", async () => {
    await call(PATH, { query: "?limit=999" });
    await call(PATH, { query: "?limit=0" });
    await call(PATH, { query: "?limit=abc" });
    const limits = state.calls
      .filter((c) => c.method === "limit")
      .map((c) => c.args[0]);
    expect(limits).toEqual([50, 1, 30]);
  });

  test("대상 조회가 실패하면 500 problem 이고 문구는 그대로다", async () => {
    state.results = {
      performance_session_vectors: { data: null, error: { message: "boom" } },
    };
    const res = await call(PATH);
    expect(res.status).toBe(500);
    expect((await res.json()).detail).toBe("세션 벡터 임베딩에 실패했습니다.");
  });
});
