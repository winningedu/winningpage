// GET /api/checkout/order: 결제 요청 주문과 상품을 호출자 토큰의 클라이언트로 읽는다(RLS 그대로).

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
import { checkoutOrder } from "#api/_routes/checkout/order.js";

const app = createRootApp().route("/api/checkout/order", checkoutOrder);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  query = "?orderId=o1",
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request(`/api/checkout/order${query}`, {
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

const ORDER = {
  id: "o1",
  status: "pending",
  approval_status: "requested",
  order_name: "테스트 주문",
  list_amount: 10000,
  discount_amount: 0,
  amount: 10000,
  student_profile_id: "s1",
  requested_at: "2026-12-11T01:00:00Z",
  responded_at: null,
};
const ITEM = {
  id: 7,
  name: "상품",
  list_price: 10000,
  price: 10000,
  quantity: 1,
  product_id: "p1",
  service_key: "goal",
};

describe("GET /api/checkout/order", () => {
  test("토큰이 없으면 401 이고 아무것도 읽지 않는다", async () => {
    const r = await call("GET", "?orderId=o1", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 주문과 상품을 화면이 쓰는 칸만 읽어 돌려준다", async () => {
    kit.rows.orders = { data: ORDER, error: null };
    kit.rows.order_items = { data: [ITEM], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      order: ORDER,
      items: [ITEM],
      coupon_discount_amount: 0,
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "orders",
        chain: [
          [
            "select",
            [
              "id, status, approval_status, approval_method, order_name, list_amount, discount_amount, amount, student_profile_id, requested_at, responded_at",
            ],
          ],
          ["eq", ["id", "o1"]],
          ["maybeSingle", []],
        ],
      },
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "order_items",
        chain: [
          [
            "select",
            ["id, name, list_price, price, quantity, product_id, service_key"],
          ],
          ["eq", ["order_id", "o1"]],
        ],
      },
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "coupon_redemptions",
        chain: [
          ["select", ["discount_amount"]],
          ["eq", ["order_id", "o1"]],
          ["is", ["voided_at", null]],
        ],
      },
    ]);
  });

  test("취소되지 않은 쿠폰 사용 내역의 할인액 합을 coupon_discount_amount 로 준다", async () => {
    kit.rows.orders = { data: ORDER, error: null };
    kit.rows.order_items = { data: [ITEM], error: null };
    kit.rows.coupon_redemptions = {
      data: [{ discount_amount: 700 }, { discount_amount: 300 }],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body.coupon_discount_amount).toBe(1000);
  });

  test("쿠폰 사용 내역 읽기 오류는 500 이다", async () => {
    kit.rows.orders = { data: ORDER, error: null };
    kit.rows.order_items = { data: [ITEM], error: null };
    kit.rows.coupon_redemptions = {
      data: null,
      error: pgError("XX000", "boom"),
    };

    expect((await call("GET")).status).toBe(500);
  });

  test("주문이 없거나 RLS 로 안 보이면 404 ORDER_NOT_FOUND 이고 상품은 읽지 않는다", async () => {
    kit.rows.orders = { data: null, error: null };

    const r = await call("GET");

    expect(r.status).toBe(404);
    expect(r.body.code).toBe("ORDER_NOT_FOUND");
    expect(kit.calls.map((c) => c.name)).toEqual(["orders"]);
  });

  test("주문 읽기 오류는 500 이다", async () => {
    kit.rows.orders = { data: null, error: pgError("XX000", "boom") };

    expect((await call("GET")).status).toBe(500);
  });

  test("상품 읽기 오류는 500 이다", async () => {
    kit.rows.orders = { data: ORDER, error: null };
    kit.rows.order_items = { data: null, error: pgError("XX000", "boom") };

    expect((await call("GET")).status).toBe(500);
  });

  test("orderId 가 없으면 400 이다", async () => {
    const r = await call("GET", "");

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
