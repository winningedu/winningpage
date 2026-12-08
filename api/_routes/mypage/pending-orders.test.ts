// GET /api/mypage/pending-orders: 학부모가 받은 결제 요청 목록(ParentPaymentsTab 의 결제 신청하기 섹션).
// 조회는 옛 브라우저 조회와 같은 사슬이다. 옛 조회와 다른 점: 조회 오류는 빈 목록으로 삼키지 않고 500 이다(화면은 이전 목록을 그대로 둔다).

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
import { pendingOrders } from "./pending-orders.js";

const app = createRootApp().route("/api/mypage/pending-orders", pendingOrders);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (method: string, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/mypage/pending-orders", {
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

const PENDING_COLUMNS =
  "id, order_name, amount, status, approval_status, approval_method, student_profile_id, created_at, order_items(name, list_price, price, quantity, product_id), list_amount, discount_amount, coupon_redemptions(discount_amount, voided_at, coupons(title))";

const ROW = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  status: "pending",
  approval_status: "requested",
  student_profile_id: "s1",
  created_at: "2026-11-02T00:00:00Z",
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

describe("GET /api/mypage/pending-orders", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("옛 브라우저 조회와 같은 사슬로 호출자 토큰의 클라이언트가 읽는다", async () => {
    kit.rows.orders = { data: [ROW], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "orders",
        chain: [
          ["select", [PENDING_COLUMNS]],
          ["eq", ["parent_profile_id", ME]],
          ["eq", ["status", "pending"]],
          ["in", ["approval_status", ["requested", "approved"]]],
          ["order", ["created_at", { ascending: false }]],
        ],
      },
    ]);
  });

  test("결제 요청이 없으면 빈 목록이다", async () => {
    kit.rows.orders = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
  });

  test("조회 오류는 500 이다", async () => {
    kit.rows.orders = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
