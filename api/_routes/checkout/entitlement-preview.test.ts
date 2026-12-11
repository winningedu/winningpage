// GET /api/checkout/entitlement-preview: 주문 읽기 권한은 호출자 토큰(RLS)이 정하고, 날짜는 부여와 같은 DB 함수가 낸다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
} from "#api/_lib/checkout/checkout.testkit.js";

const hoisted = vi.hoisted(() => ({
  previewCalls: [] as { name: string; args: unknown }[],
  preview: { data: null as unknown, error: null as Error | null },
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...createAuthAdmin(),
    rpc: async (name: string, args: unknown) => {
      hoisted.previewCalls.push({ name, args });
      return hoisted.preview;
    },
  }),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { entitlementPreview } from "#api/_routes/checkout/entitlement-preview.js";

const app = createRootApp().route(
  "/api/checkout/entitlement-preview",
  entitlementPreview,
);

const HEADERS = {
  authorization: `Bearer ${GOOD_TOKEN}`,
  "x-time-zone": "America/New_York",
};
const PRODUCT_A = "0b8f3a52-6c1d-4c7e-9a51-1f0f6a3c2b11";
const PRODUCT_B = "7d2e9c14-3a8b-4f60-8e27-5b9d4a1c6e22";

const call = async (
  query = "?orderId=o1",
  headers: Record<string, string> = HEADERS,
) => {
  const res = await app.request(`/api/checkout/entitlement-preview${query}`, {
    headers,
  });
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  kit.reset();
  kit.rows.orders = { data: { id: "o1" }, error: null };
  hoisted.previewCalls = [];
  hoisted.preview = {
    data: [
      {
        program_key: "goal",
        program_name: "목표관리",
        starts_at: "2026-12-06T15:00:00+00:00",
        expires_at: "2027-01-07T15:00:00+00:00",
      },
    ],
    error: null,
  };
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/checkout/entitlement-preview", () => {
  test("보는 사람의 시간대로 부여 함수에서 계산한 서비스별 끝을 돌려준다", async () => {
    const r = await call();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [{ name: "목표관리", expiresAt: "2027-01-07T15:00:00+00:00" }],
    });
    expect(hoisted.previewCalls).toEqual([
      {
        name: "fn_entitlement_preview",
        args: { p_order_id: "o1", p_tz: "America/New_York" },
      },
    ]);
    expect(kit.calls.map((c) => [c.token, c.name])).toEqual([
      [GOOD_TOKEN, "orders"],
    ]);
  });

  test("바꿔 고른 상품이 있으면 그 상품 목록을 넘긴다", async () => {
    await call(`?orderId=o1&productIds=${PRODUCT_A},${PRODUCT_B}`);

    expect(hoisted.previewCalls[0]?.args).toEqual({
      p_order_id: "o1",
      p_tz: "America/New_York",
      p_product_ids: [PRODUCT_A, PRODUCT_B],
    });
  });

  test("상품 id 가 uuid 가 아니면 400 이고 계산하지 않는다", async () => {
    const r = await call("?orderId=o1&productIds=abc");

    expect(r.status).toBe(400);
    expect(hoisted.previewCalls).toEqual([]);
  });

  test("시간대 헤더가 없으면 400 TIME_ZONE_REQUIRED 이고 기본값으로 계산하지 않는다", async () => {
    const r = await call("?orderId=o1", {
      authorization: HEADERS.authorization,
    });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "TIME_ZONE_REQUIRED" });
    expect(hoisted.previewCalls).toEqual([]);
  });

  test("주문이 안 보이면 404 이고 계산하지 않는다", async () => {
    kit.rows.orders = { data: null, error: null };

    const r = await call();

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "ORDER_NOT_FOUND" });
    expect(hoisted.previewCalls).toEqual([]);
  });

  test("계산이 실패하면 500 이다", async () => {
    hoisted.preview = { data: null, error: new Error("db down") };

    const r = await call();

    expect(r.status).toBe(500);
  });
});
