// GET /api/cron/coupon-after-30-days 계약 검증. 발급 규칙은 scripts/coupon-after-30-days.spec.sql 이 검증한다.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  calls: [] as string[],
  result: { data: 0 as number | null, error: null as { code: string } | null },
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    rpc: async (name: string) => {
      state.calls.push(name);
      return state.result;
    },
  }),
}));

import handler from "#api/cron/coupon-after-30-days.js";

async function get(authorization?: string) {
  const res = await handler.fetch(
    new Request("https://example.test/api/cron/coupon-after-30-days", {
      headers: authorization ? { authorization } : {},
    }),
  );
  return { status: res.status, body: (await res.json()) as unknown };
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.calls = [];
  state.result = { data: 0, error: null };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/coupon-after-30-days", () => {
  test("크론 인증이 없으면 401 이고 발급하지 않는다 (CPN-03#3.9)", async () => {
    expect((await get("Bearer wrong")).status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  test("30일 발급 함수를 한 번 부르고 발급 수를 돌려준다 (CPN-03#3.9)", async () => {
    state.result = { data: 3, error: null };

    const r = await get("Bearer cron-secret");

    expect(r).toEqual({ status: 200, body: { granted: 3 } });
    expect(state.calls).toEqual(["fn_grant_after_30_days_coupons"]);
  });

  test("vercel.json 에 매일 20:30 UTC 일정이 등록돼 있다 (CPN-03#3.9)", () => {
    const { crons } = JSON.parse(
      readFileSync(`${import.meta.dirname}/../../../vercel.json`, "utf8"),
    ) as {
      crons: { path: string; schedule: string }[];
    };

    expect(crons).toContainEqual({
      path: "/api/cron/coupon-after-30-days",
      schedule: "30 20 * * *",
    });
  });

  test("발급 함수가 실패하면 500 이다 (CPN-03#3.9)", async () => {
    state.result = { data: null, error: { code: "XX000" } };

    expect((await get("Bearer cron-secret")).status).toBe(500);
  });
});
