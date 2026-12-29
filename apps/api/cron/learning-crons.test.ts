// GET /api/cron/growth-archive, growth-resume, inquiry-archive: Hono 진입 파일의 응답 모양과 순서.
// 인증 실패는 problem 401, 성공 바디에는 ok 가 없다. HEAD 는 상태를 바꾸는 GET 이라 어떤 일보다 먼저 405 다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

interface Deferred {
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
}

function deferred(): Deferred {
  let resolve: (value: unknown) => void = () => {};
  const promise = new Promise<unknown>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const state = vi.hoisted(() => ({
  secret: "cron-secret" as string | undefined,
  calls: [] as string[],
  // 표마다 돌려줄 결과. 함수면 부를 때 정한다.
  results: {} as Record<string, () => unknown>,
  dbCreated: 0,
  archived: [] as string[],
  patches: [] as unknown[],
  removed: [] as unknown[],
}));

function chain(name: string) {
  state.calls.push(name);
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "then") {
          return (
            resolve: (v: unknown) => void,
            reject: (e: unknown) => void,
          ) =>
            Promise.resolve(
              (state.results[name] ?? (() => ({ data: [], error: null })))(),
            ).then(resolve, reject);
        }
        return () => proxy;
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
      from: (table: string) => ({
        select: () => chain(`${table}.select`),
        update: (patch: unknown) => {
          state.patches.push(patch);
          return chain(`${table}.update`);
        },
      }),
      storage: {
        from: () => ({
          remove: (paths: unknown) => {
            state.removed.push(paths);
            return chain("storage.remove");
          },
        }),
      },
    };
  },
}));
vi.mock("#api/_lib/inquiry/evaluateDb.js", () => ({
  archiveExpiredSessions: async () => state.archived,
}));

import growthArchive from "#api/cron/growth-archive.js";
import growthResume from "#api/cron/growth-resume.js";
import inquiryArchive from "#api/cron/inquiry-archive.js";

const ENTRIES = {
  "/api/cron/growth-archive": growthArchive,
  "/api/cron/growth-resume": growthResume,
  "/api/cron/inquiry-archive": inquiryArchive,
} as const;

type CronPath = keyof typeof ENTRIES;

async function call(
  path: CronPath,
  init: { method?: string; authorization?: string } = {},
): Promise<Response> {
  return ENTRIES[path].fetch(
    new Request(`https://example.test${path}`, {
      method: init.method ?? "GET",
      headers: { authorization: init.authorization ?? "Bearer cron-secret" },
    }),
  );
}

const PATHS = Object.keys(ENTRIES) as CronPath[];

beforeEach(() => {
  state.secret = "cron-secret";
  state.calls = [];
  state.results = {};
  state.dbCreated = 0;
  state.archived = [];
  state.patches = [];
  state.removed = [];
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
    expect(body.detail).toBe("Unauthorized");
    expect(state.dbCreated).toBe(0);
  });

  test("CRON_SECRET 이 없으면 401 이다", async () => {
    state.secret = undefined;
    expect((await call(path)).status).toBe(401);
  });

  test("HEAD 는 인증과 DB 보다 먼저 405 이고 Allow 는 GET, HEAD 다", async () => {
    const res = await call(path, { method: "HEAD" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
    expect(state.dbCreated).toBe(0);
  });

  test("POST 는 405 다", async () => {
    const res = await call(path, { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});

describe("growth-archive", () => {
  test("성공 바디는 ok 없이 archived, ids, uploadsSwept 다", async () => {
    state.results["growth_reports.update"] = () => ({
      data: [{ id: "r1" }],
      error: null,
    });
    const res = await call("/api/cron/growth-archive");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      archived: 1,
      ids: ["r1"],
      uploadsSwept: 0,
    });
  });

  test("보관 갱신과 업로드 고아 조회를 함께 시작한다", async () => {
    const update = deferred();
    state.results["growth_reports.update"] = () => update.promise;
    const pending = call("/api/cron/growth-archive");
    await vi.waitFor(() =>
      expect(state.calls).toEqual([
        "growth_reports.update",
        "growth_uploads.select",
      ]),
    );
    update.resolve({ data: [], error: null });
    expect((await pending).status).toBe(200);
  });

  test("둘 다 실패하면 보관 갱신 오류가 먼저다(500 문구 그대로)", async () => {
    state.results["growth_reports.update"] = () => ({
      data: null,
      error: new Error("update failed"),
    });
    state.results["growth_uploads.select"] = () => ({
      data: null,
      error: new Error("select failed"),
    });
    const res = await call("/api/cron/growth-archive");
    expect(res.status).toBe(500);
    expect((await res.json()).detail).toBe(
      "성장설계 미완 회차 보관 처리 중 오류가 발생했습니다.",
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ message: "update failed" }),
    );
  });
});

describe("growth-archive 지우지 못한 원본", () => {
  const left = (id: string, extraction_error: string) => ({
    id,
    profile_id: "p1",
    mime_type: "application/pdf",
    extraction_error,
  });
  // 첫 조회는 처리 중 고아, 둘째 조회는 원본이 남은 행이다.
  const leftRows = () => {
    let reads = 0;
    state.results["growth_uploads.select"] = () => ({
      data:
        reads++ === 0
          ? []
          : [
              left("u1", "원본 삭제 실패"),
              left("u2", "생활기록부 감지, 원본 삭제 실패"),
            ],
      error: null,
    });
  };

  test("다시 지우고 표시를 걷어 원래 사유로 되돌린다", async () => {
    leftRows();
    expect((await call("/api/cron/growth-archive")).status).toBe(200);
    expect(state.removed).toEqual([["p1/u1.pdf", "p1/u2.pdf"]]);
    expect(state.patches.slice(1)).toEqual([
      { extraction_error: null },
      { extraction_error: "생활기록부 감지" },
    ]);
  });

  test("또 지우지 못하면 표시를 남긴다", async () => {
    leftRows();
    state.results["storage.remove"] = () => ({ error: new Error("boom") });
    expect((await call("/api/cron/growth-archive")).status).toBe(200);
    // 남은 update 는 회차 보관 하나뿐이다.
    expect(state.patches).toHaveLength(1);
  });

  test("처리 중 고아의 원본을 지우지 못하면 다음에 다시 지우게 표시한다", async () => {
    let reads = 0;
    state.results["growth_uploads.select"] = () => ({
      data: reads++ === 0 ? [left("u3", "")] : [],
      error: null,
    });
    state.results["storage.remove"] = () => ({ error: new Error("boom") });
    await call("/api/cron/growth-archive");
    expect(state.patches).toContainEqual(
      expect.objectContaining({
        extraction_status: "failed",
        extraction_error: "미처리 만료, 원본 삭제 실패",
      }),
    );
  });
});

describe("growth-resume", () => {
  test("성공 바디는 ok 없이 resumed, reversed, reverseFailed, tookMs 다", async () => {
    const res = await call("/api/cron/growth-resume");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      "resumed",
      "reverseFailed",
      "reversed",
      "tookMs",
    ]);
    expect(body.resumed).toEqual([]);
  });
});

describe("inquiry-archive", () => {
  test("성공 바디는 ok 없이 archived, ids 다", async () => {
    state.archived = ["s1", "s2"];
    const res = await call("/api/cron/inquiry-archive");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ archived: 2, ids: ["s1", "s2"] });
  });
});
