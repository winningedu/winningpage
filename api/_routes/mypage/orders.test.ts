// GET /api/mypage/orders: 마이페이지 결제 내역(주문과 환불 신청). 두 조회는 옛 브라우저 조회(useMyPageOrders)와 같은 사슬이다.
// 옛 조회와 다른 점: 조회 오류는 빈 목록으로 삼키지 않고 500 이다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
} from "../../_lib/mypage/mypage.testkit.js";

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("../../_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "../../_lib/hono/root.js";
import { orders } from "./orders.js";

const app = createRootApp().route("/api/mypage/orders", orders);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/mypage/orders", { method, headers });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const ORDER_COLUMNS =
  "id, order_name, amount, paid_at, status, approval_status, approval_method, reject_reason, method, vat:raw->>vat, card:raw->card, virtual_account:raw->virtualAccount, easy_pay:raw->easyPay, cash_receipt:raw->cashReceipt, approved_at:raw->>approvedAt, order_items(name, list_price, price, quantity, product_id), list_amount, discount_amount, coupon_redemptions(discount_amount, voided_at, coupons(title))";

const REFUND_COLUMNS =
  "id, order_id, order_name, amount, gross_amount, reason, status, approval_status, student_profile_id, created_at, quote, order_item_ids, terms_version, account_parent_named";

const ORDER = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  paid_at: "2026-11-02T00:00:00Z",
  status: "paid",
  approval_status: "approved",
  reject_reason: null,
  method: "카드",
  vat: "91",
  card: { cardType: "신용", number: "1234" },
  virtual_account: null,
  easy_pay: null,
  cash_receipt: null,
  approved_at: "2026-11-02T00:00:00Z",
  order_items: [
    {
      name: "위닝 목표관리",
      list_price: 1000,
      price: 1000,
      quantity: 1,
      product_id: "p1",
    },
  ],
  list_amount: 1000,
  discount_amount: 0,
  coupon_redemptions: [],
};

const REFUND = {
  id: 7,
  order_id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 900,
  gross_amount: 1000,
  reason: "단순 변심",
  status: "requested",
  approval_status: "requested",
  student_profile_id: "s1",
  created_at: "2026-11-03T00:00:00Z",
  quote: [],
  order_item_ids: null,
  terms_version: "v10",
  account_parent_named: false,
};

describe("GET /api/mypage/orders", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("옛 브라우저 조회와 같은 사슬로 두 목록을 읽어 돌려준다", async () => {
    kit.rows.orders = { data: [ORDER], error: null };
    kit.rows.refund_requests = { data: [REFUND], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ orders: [ORDER], refunds: [REFUND] });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "orders",
        chain: [
          ["select", [ORDER_COLUMNS]],
          ["or", [`parent_profile_id.eq.${ME},student_profile_id.eq.${ME}`]],
          [
            "in",
            [
              "status",
              ["pending", "paid", "waiting_deposit", "canceled", "refunded"],
            ],
          ],
          ["order", ["created_at", { ascending: false }]],
        ],
      },
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "refund_requests",
        chain: [
          ["select", [REFUND_COLUMNS]],
          ["or", [`student_profile_id.eq.${ME},parent_profile_id.eq.${ME}`]],
          ["order", ["created_at", { ascending: false }]],
        ],
      },
    ]);
  });

  test("내역이 없으면 빈 목록 둘이다", async () => {
    kit.rows.orders = { data: [], error: null };
    kit.rows.refund_requests = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ orders: [], refunds: [] });
  });

  test("주문 조회 오류는 500 이다", async () => {
    kit.rows.orders = { data: null, error: new Error("boom") };
    kit.rows.refund_requests = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("환불 신청 조회 오류는 500 이다", async () => {
    kit.rows.orders = { data: [], error: null };
    kit.rows.refund_requests = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
