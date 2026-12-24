// GET /api/cron/qna-cleanup 계약 검증. 대기 첨부 24시간 정리와 3년 보관 정리, 크론 인증 없이는 아무것도 지우지 않는다.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

interface Row {
  id: string;
  post_id?: string | null;
  path?: string;
  created_at: string;
}

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  removeCalls: [] as string[][],
  failPaths: new Set<string>(),
  readError: null as { code: string; message: string } | null,
}));

function matches(row: Row, filters: ((r: Row) => boolean)[]) {
  return filters.every((f) => f(row));
}

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          state.removeCalls.push(paths);
          return paths.some((p) => state.failPaths.has(p))
            ? { data: null, error: { message: "storage down" } }
            : { data: [], error: null };
        },
      }),
    },
    from: (table: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      let op: "select" | "delete" = "select";
      let head = false;
      let window: [number, number] = [0, 999];
      const q = {
        select: (_cols: string, opts?: { head?: boolean }) => {
          head = Boolean(opts?.head);
          return q;
        },
        delete: () => {
          op = "delete";
          return q;
        },
        order: () => q,
        // 실제 PostgREST 처럼 range 가 없으면 앞 1000행만 준다(max-rows).
        range: (from: number, to: number) => {
          window = [from, Math.min(to, from + 999)];
          return q;
        },
        is: (col: string, v: unknown) => {
          filters.push((r) => ((r as never)[col] ?? null) === v);
          return q;
        },
        lt: (col: string, v: string) => {
          filters.push((r) => Date.parse((r as never)[col]) < Date.parse(v));
          return q;
        },
        in: (col: string, values: unknown[]) => {
          filters.push((r) => values.includes((r as never)[col]));
          return q;
        },
        // biome-ignore lint/suspicious/noThenProperty: 실제 쿼리 빌더처럼 await 로 실행되게 하는 가짜다.
        then: (resolve: (v: unknown) => void) => {
          const rows = state.tables[table] ?? [];
          if (op === "delete") {
            const hit = rows.filter((r) => matches(r, filters));
            if (
              table === "qna_posts" &&
              hit.some((p) =>
                (state.tables.qna_attachments ?? []).some(
                  (a) => a.post_id === p.id,
                ),
              )
            ) {
              return resolve({ error: { code: "23503", message: "fk" } });
            }
            state.tables[table] = rows.filter((r) => !hit.includes(r));
            return resolve({ error: null });
          }
          if (state.readError) {
            return resolve({ data: null, error: state.readError });
          }
          const hit = rows.filter((r) => matches(r, filters));
          return resolve(
            head
              ? { data: null, count: hit.length, error: null }
              : { data: hit.slice(window[0], window[1] + 1), error: null },
          );
        },
      };
      return q;
    },
  }),
}));

import handler from "#api/cron/qna-cleanup.js";

const NOW = "2026-12-04T20:10:00.000Z";
const HOURS_AGO = (h: number) =>
  new Date(Date.parse(NOW) - h * 3600_000).toISOString();

async function get(authorization?: string, method = "GET") {
  const res = await handler.fetch(
    new Request("https://example.test/api/cron/qna-cleanup", {
      method,
      headers: authorization ? { authorization } : {},
    }),
  );
  return { status: res.status, body: (await res.json()) as unknown };
}

const ids = (table: string) => (state.tables[table] ?? []).map((r) => r.id);

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.useFakeTimers({ now: new Date(NOW) });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.tables = { qna_attachments: [], qna_posts: [] };
  state.removeCalls = [];
  state.failPaths = new Set();
  state.readError = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("GET /api/cron/qna-cleanup", () => {
  test.each([
    ["Authorization 헤더가 없음", undefined],
    ["비밀값이 틀림", "Bearer wrong"],
  ])("%s 이면 401 이고 아무것도 지우지 않는다", async (_l, header) => {
    state.tables.qna_attachments = [
      { id: "a", post_id: null, path: "p/a", created_at: HOURS_AGO(30) },
    ];

    const r = await get(header);

    expect(r.status).toBe(401);
    expect(state.removeCalls).toHaveLength(0);
    expect(ids("qna_attachments")).toEqual(["a"]);
  });

  test.each(["HEAD", "POST"])("%s 는 405 이다", async (method) => {
    const res = await handler.fetch(
      new Request("https://example.test/api/cron/qna-cleanup", {
        method,
        headers: { authorization: "Bearer cron-secret" },
      }),
    );

    expect(res.status).toBe(405);
    expect(state.removeCalls).toHaveLength(0);
  });

  test("24시간 넘은 대기 첨부(버린 것 포함)는 파일과 행을 지우고 23시간 것은 남긴다", async () => {
    state.tables.qna_attachments = [
      { id: "old", post_id: null, path: "p/old", created_at: HOURS_AGO(25) },
      { id: "new", post_id: null, path: "p/new", created_at: HOURS_AGO(23) },
      {
        id: "linked",
        post_id: "x",
        path: "p/linked",
        created_at: HOURS_AGO(90),
      },
    ];

    const r = await get("Bearer cron-secret");

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      pending: { deleted: 1, blocked: 0 },
      expired: { attachmentsDeleted: 0, postsDeleted: 0, blocked: 0 },
    });
    expect(state.removeCalls).toEqual([["p/old"]]);
    expect(ids("qna_attachments")).toEqual(["new", "linked"]);
  });

  test("이미 파일이 없는 대기 첨부도 행은 지운다(remove 는 없는 파일을 성공으로 본다)", async () => {
    state.tables.qna_attachments = [
      { id: "gone", post_id: null, path: "p/gone", created_at: HOURS_AGO(48) },
    ];

    const r = await get("Bearer cron-secret");

    expect(r.body).toMatchObject({ pending: { deleted: 1, blocked: 0 } });
    expect(ids("qna_attachments")).toEqual([]);
  });

  test("100개씩 나눠 지우고 remove 가 실패한 묶음의 행은 남기며 blocked 로 센다", async () => {
    state.tables.qna_attachments = Array.from({ length: 150 }, (_, i) => ({
      id: "a" + i,
      post_id: null,
      path: "p/" + i,
      created_at: HOURS_AGO(30),
    }));
    state.failPaths.add("p/120");

    const r = await get("Bearer cron-secret");

    expect(state.removeCalls.map((c) => c.length)).toEqual([100, 50]);
    expect(r.body).toMatchObject({ pending: { deleted: 100, blocked: 50 } });
    expect(ids("qna_attachments")).toHaveLength(50);
  });

  test("대기 첨부가 1000개를 넘어도 한 번에 모두 지우고 남은 수는 0이다", async () => {
    state.tables.qna_attachments = Array.from({ length: 1500 }, (_, i) => ({
      id: `a${i}`,
      post_id: null,
      path: `p/${i}`,
      created_at: HOURS_AGO(30),
    }));

    const r = await get("Bearer cron-secret");

    expect(r.body).toMatchObject({ pending: { deleted: 1500, blocked: 0 } });
    expect(ids("qna_attachments")).toEqual([]);
  });

  test("만료 글이 1000개를 넘어도 모두 지운다", async () => {
    state.tables.qna_posts = Array.from({ length: 1200 }, (_, i) => ({
      id: `post${i}`,
      created_at: "2023-01-01T00:00:00.000Z",
    }));

    const r = await get("Bearer cron-secret");

    expect(r.body).toMatchObject({
      expired: { attachmentsDeleted: 0, postsDeleted: 1200, blocked: 0 },
    });
    expect(ids("qna_posts")).toEqual([]);
  });

  test("만료 글의 첨부가 한 묶음에서 1000개를 넘어도 모두 지운다", async () => {
    state.tables.qna_posts = [
      { id: "big", created_at: "2023-01-01T00:00:00.000Z" },
    ];
    state.tables.qna_attachments = Array.from({ length: 1100 }, (_, i) => ({
      id: `b${i}`,
      post_id: "big",
      path: `p/b${i}`,
      created_at: HOURS_AGO(9000),
    }));

    const r = await get("Bearer cron-secret");

    expect(r.body).toMatchObject({
      expired: { attachmentsDeleted: 1100, postsDeleted: 1, blocked: 0 },
    });
  });

  test("3년 지난 글에 나중에 붙은 첨부(첨부 created_at 은 최근)도 같은 날 첨부와 함께 글을 지운다", async () => {
    state.tables.qna_posts = [
      { id: "post-old", created_at: "2023-12-03T00:00:00.000Z" },
    ];
    state.tables.qna_attachments = [
      {
        id: "late",
        post_id: "post-old",
        path: "p/late",
        created_at: HOURS_AGO(2),
      },
    ];

    const r = await get("Bearer cron-secret");

    expect(r.body).toEqual({
      cutoff: "2023-12-04T20:10:00.000Z",
      pending: { deleted: 0, blocked: 0 },
      expired: { attachmentsDeleted: 1, postsDeleted: 1, blocked: 0 },
    });
    expect(state.removeCalls).toEqual([["p/late"]]);
    expect(ids("qna_attachments")).toEqual([]);
    expect(ids("qna_posts")).toEqual([]);
  });

  test("첨부 remove 가 실패한 글은 남고 expired.blocked 로 센다, 3년 안 글은 건드리지 않는다", async () => {
    state.tables.qna_posts = [
      { id: "stuck", created_at: "2023-01-01T00:00:00.000Z" },
      { id: "fine", created_at: "2023-01-01T00:00:00.000Z" },
      { id: "young", created_at: "2023-12-05T00:00:00.000Z" },
    ];
    state.tables.qna_attachments = [
      { id: "s1", post_id: "stuck", path: "p/s1", created_at: HOURS_AGO(9000) },
      { id: "y1", post_id: "young", path: "p/y1", created_at: HOURS_AGO(9000) },
    ];
    state.failPaths.add("p/s1");

    const r = await get("Bearer cron-secret");

    expect(r.body).toMatchObject({
      expired: { attachmentsDeleted: 0, postsDeleted: 1, blocked: 1 },
    });
    expect(ids("qna_posts")).toEqual(["stuck", "young"]);
    expect(ids("qna_attachments")).toEqual(["s1", "y1"]);
  });

  test("DB 읽기가 실패하면 500 이고 원본 오류 내용을 로그에 싣지 않는다", async () => {
    state.readError = { code: "XX000", message: "row text secret" };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const r = await get("Bearer cron-secret");

    expect(r.status).toBe(500);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("row text secret");
  });

  test("vercel.json 에 매일 20:10 UTC 일정이 등록돼 있다", () => {
    const { crons } = JSON.parse(
      readFileSync(`${import.meta.dirname}/../../../vercel.json`, "utf8"),
    ) as {
      crons: { path: string; schedule: string }[];
    };

    expect(crons).toContainEqual({
      path: "/api/cron/qna-cleanup",
      schedule: "10 20 * * *",
    });
  });
});
