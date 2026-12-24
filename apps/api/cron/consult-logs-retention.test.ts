// GET /api/cron/consult-logs-retention 계약 검증. 작성 3년이 지난 상담 기록만 지우고, 크론 인증 없이는 아무것도 지우지 않는다.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as {
    table: string;
    op: string;
    column?: string;
    value?: unknown;
  }[],
  result: { data: [{ id: "a" }, { id: "b" }], error: null } as {
    data: { id: string }[] | null;
    error: unknown;
  },
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    from: (table: string) => ({
      delete: () => ({
        lt: (column: string, value: unknown) => {
          state.calls.push({ table, op: "delete", column, value });
          return { select: async () => state.result };
        },
      }),
    }),
  }),
}));

import handler from "#api/cron/consult-logs-retention.js";

async function get(authorization?: string, method = "GET") {
  const res = await handler.fetch(
    new Request("https://example.test/api/cron/consult-logs-retention", {
      method,
      headers: authorization ? { authorization } : {},
    }),
  );
  return { status: res.status, body: (await res.json()) as unknown };
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  state.calls = [];
  state.result = { data: [{ id: "a" }, { id: "b" }], error: null };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("GET /api/cron/consult-logs-retention", () => {
  test("작성 3년 전(같은 달력 날짜)보다 오래된 기록을 지우고 기준 시각과 건수를 돌려준다", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-04T20:00:00.000Z") });
    vi.spyOn(console, "log").mockImplementation(() => {});

    const r = await get("Bearer cron-secret");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ cutoff: "2023-12-04T20:00:00.000Z", deleted: 2 });
    expect(state.calls).toEqual([
      {
        table: "member_consult_logs",
        op: "delete",
        column: "created_at",
        value: "2023-12-04T20:00:00.000Z",
      },
    ]);
  });

  test("윤일에 돌면 3년 전 2월 29일이 없어 3월 1일이 기준이다(하루 일찍 지우지 않는다)", async () => {
    vi.useFakeTimers({ now: new Date("2028-02-29T20:00:00.000Z") });
    vi.spyOn(console, "log").mockImplementation(() => {});

    const r = await get("Bearer cron-secret");

    expect(r.body).toMatchObject({ cutoff: "2025-03-01T20:00:00.000Z" });
  });

  test.each([
    ["Authorization 헤더가 없음", undefined],
    ["비밀값이 틀림", "Bearer wrong"],
  ])("%s 이면 401 이고 아무것도 지우지 않는다", async (_label, header) => {
    const r = await get(header);

    expect(r.status).toBe(401);
    expect(state.calls).toHaveLength(0);
  });

  test("CRON_SECRET 이 설정되지 않았으면 401 이다(fail-closed)", async () => {
    vi.stubEnv("CRON_SECRET", "");
    vi.spyOn(console, "error").mockImplementation(() => {});

    const r = await get("Bearer ");

    expect(r.status).toBe(401);
    expect(state.calls).toHaveLength(0);
  });

  test("GET 이외의 메서드는 405 이다", async () => {
    const r = await get("Bearer cron-secret", "POST");

    expect(r.status).toBe(405);
    expect(state.calls).toHaveLength(0);
  });

  test("삭제가 실패하면 500 이다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.result = {
      data: null,
      error: Object.assign(new Error("boom"), { code: "XX000" }),
    };

    const r = await get("Bearer cron-secret");

    expect(r.status).toBe(500);
  });

  test("vercel.json 에 매일 20:00 UTC 일정이 등록돼 있다", () => {
    const { crons } = JSON.parse(
      readFileSync(`${import.meta.dirname}/../../../vercel.json`, "utf8"),
    ) as {
      crons: { path: string; schedule: string }[];
    };

    expect(crons).toContainEqual({
      path: "/api/cron/consult-logs-retention",
      schedule: "0 20 * * *",
    });
  });
});
