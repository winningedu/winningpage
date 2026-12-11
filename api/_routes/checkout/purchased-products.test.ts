// GET /api/checkout/purchased-products: 본인이 결제를 마쳤거나 입금 대기 중인 주문의 상품 slug 를 호출자 토큰의 클라이언트로 읽는다(orders own read RLS).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  pgError,
} from "#api/_lib/checkout/checkout.testkit.js";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { purchasedProducts } from "#api/_routes/checkout/purchased-products.js";

const app = createRootApp().route(
  "/api/checkout/purchased-products",
  purchasedProducts,
);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/checkout/purchased-products", {
    method,
    headers,
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/checkout/purchased-products", () => {
  test("토큰이 없으면 401 이고 아무것도 읽지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("본인(student_profile_id) 의 paid, waiting_deposit 주문 상품 slug 를 한 줄로 펴서 돌려준다", async () => {
    kit.rows.orders = {
      data: [
        {
          id: "o1",
          order_items: [{ product_slug: "busan-9900" }, { product_slug: null }],
        },
        { id: "o2", order_items: [] },
      ],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [{ product_slug: "busan-9900" }, { product_slug: null }],
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "orders",
        chain: [
          ["select", ["id, status, order_items(product_slug)"]],
          ["eq", ["student_profile_id", "me"]],
          ["in", ["status", ["paid", "waiting_deposit"]]],
        ],
      },
    ]);
  });

  test("입금 기한이 지난 가상계좌 주문은 서버 상태 말로 걸러 상품을 내지 않는다", async () => {
    kit.rows.orders = {
      data: [
        { id: "paid1", status: "paid", order_items: [{ product_slug: "a" }] },
        {
          id: "va-expired",
          status: "waiting_deposit",
          order_items: [{ product_slug: "b" }],
        },
        {
          id: "va-waiting",
          status: "waiting_deposit",
          order_items: [{ product_slug: "c" }],
        },
      ],
      error: null,
    };
    kit.rpc.fn_my_order_status = {
      data: [
        { order_id: "va-expired", status_word: "입금 기한 만료" },
        { order_id: "va-waiting", status_word: "결제 대기" },
      ],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [{ product_slug: "a" }, { product_slug: "c" }],
    });
    expect(kit.calls.filter((x) => x.kind === "rpc")).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_my_order_status",
        args: { p_order_ids: ["va-expired", "va-waiting"] },
        chain: [],
      },
    ]);
  });

  test("읽기 오류는 500 이다", async () => {
    kit.rows.orders = { data: null, error: pgError("XX000", "boom") };

    expect((await call("GET")).status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
