// GET /api/mypage/order-items?order_id=: 환불 모달이 구성 이용권 내역을 찾는 열쇠(order_item_id 와 product_id).
// 옛 브라우저 조회는 order_items select id, product_id .eq order_id 였다. 호출자 토큰으로 읽어 order_items RLS(주문 당사자만)가 그대로 적용된다.
// 옛 조회와 다른 점: 조회 오류는 빈 목록으로 삼키지 않고 500 이다(화면은 구성 줄만 생략한다).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
} from "#api/_lib/mypage/mypage.testkit.js";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { orderItems } from "#api/_routes/mypage/order-items.js";

const app = createRootApp().route("/api/mypage/order-items", orderItems);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  query = "?order_id=order_1",
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request(`/api/mypage/order-items${query}`, {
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

describe("GET /api/mypage/order-items", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", "?order_id=order_1", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("옛 브라우저 조회와 같은 사슬로 호출자 토큰의 클라이언트가 읽는다", async () => {
    kit.rows.order_items = {
      data: [
        { id: 1, product_id: "p1" },
        { id: 2, product_id: null },
      ],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        { id: 1, product_id: "p1" },
        { id: 2, product_id: null },
      ],
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "from",
        name: "order_items",
        chain: [
          ["select", ["id, product_id"]],
          ["eq", ["order_id", "order_1"]],
        ],
      },
    ]);
  });

  test("주문 번호가 없으면 400 이고 조회하지 않는다", async () => {
    const r = await call("GET", "");

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("조회 오류는 500 이다", async () => {
    kit.rows.order_items = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
