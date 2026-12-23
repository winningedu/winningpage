// POST /api/checkout/parent-purchase: 학부모가 본인 또는 연결된 자녀를 위해 결제할 주문을 바로 만든다.
// fn_parent_create_purchase 를 호출자 토큰으로 부른다. 주문과 상품 행을 새로 만들므로 Idempotency-Key 가 필수다.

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
import { parentPurchase } from "#api/_routes/checkout/parent-purchase.js";

const app = createRootApp().route(
  "/api/checkout/parent-purchase",
  parentPurchase,
);

const KEY = "5b3f0f6e-6d3f-4a43-8d5f-0f2c1b0f9a11";
const AUTH = {
  authorization: `Bearer ${GOOD_TOKEN}`,
  "idempotency-key": KEY,
  "x-time-zone": "Europe/Paris", // tz-literal-ok: 테스트가 보내는 브라우저 시간대 값
};
const BODY = {
  userId: "u1",
  items: [{ id: "p1", quantity: 2 }, { id: "p2" }],
  couponIds: ["c1"],
};

const call = async (
  method: string,
  body: unknown = BODY,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/checkout/parent-purchase", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const ROW = {
  order_id: "o1",
  order_name: "성장설계 1개월",
  list_amount: 30000,
  discount_amount: 3000,
  amount: 27000,
};
const RESPONSE = {
  orderId: "o1",
  orderName: "성장설계 1개월",
  listAmount: 30000,
  discountAmount: 3000,
  amount: 27000,
};

describe("POST /api/checkout/parent-purchase", () => {
  test("토큰이 없으면 401 이고 키도 RPC 도 건드리지 않는다", async () => {
    const r = await call("POST", BODY, { "idempotency-key": KEY });

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
    expect(kit.adminCalls).toEqual([]);
  });

  test("X-Time-Zone 이 없으면 400 TIME_ZONE_REQUIRED 이고 키도 RPC 도 건드리지 않는다", async () => {
    const r = await call("POST", BODY, {
      authorization: `Bearer ${GOOD_TOKEN}`,
      "idempotency-key": KEY,
    });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "TIME_ZONE_REQUIRED" });
    expect(kit.calls).toEqual([]);
    expect(kit.adminCalls).toEqual([]);
  });

  test("Idempotency-Key 가 없으면 400 IDEMPOTENCY_KEY_REQUIRED 이고 주문을 만들지 않는다", async () => {
    const r = await call("POST", BODY, {
      authorization: `Bearer ${GOOD_TOKEN}`,
      "x-time-zone": AUTH["x-time-zone"],
    });

    expect(r.status).toBe(400);
    expect(r.body.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 이용자, 상품, 쿠폰을 넘기고 주문 요약을 돌려준다", async () => {
    kit.rpc.fn_parent_create_purchase = { data: [ROW], error: null };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual(RESPONSE);
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_parent_create_purchase",
        args: {
          p_user_id: "u1",
          p_items: [
            { product_id: "p1", quantity: 2 },
            { product_id: "p2", quantity: 1 },
          ],
          p_coupon_ids: ["c1"],
        },
        chain: [],
      },
    ]);
  });

  test("쿠폰을 안 보내면 빈 목록으로 넘긴다", async () => {
    kit.rpc.fn_parent_create_purchase = { data: [ROW], error: null };

    await call("POST", { userId: "u1", items: [{ id: "p1" }] });

    expect(kit.calls[0]?.args).toEqual({
      p_user_id: "u1",
      p_items: [{ product_id: "p1", quantity: 1 }],
      p_coupon_ids: [],
    });
  });

  test("첫 요청은 키를 잡고 2xx 응답을 저장하며, 끝난 키는 저장한 응답을 돌려주고 주문을 다시 만들지 않는다", async () => {
    kit.rpc.fn_parent_create_purchase = { data: [ROW], error: null };
    await call("POST");
    expect(kit.adminCalls.map((c) => c.name)).toEqual([
      "fn_idempotency_claim",
      "fn_idempotency_complete",
    ]);

    kit.reset();
    kit.claim = { state: "done", status: 200, body: RESPONSE };
    const replay = await call("POST");

    expect(replay.body).toEqual(RESPONSE);
    expect(kit.calls).toEqual([]);
  });

  test.each([
    ["WC185", 403, "NOT_ORDER_PARENT"],
    ["WC186", 403, "CHILD_NOT_LINKED"],
    ["WC187", 409, "PURCHASE_PRODUCT_NOT_ALLOWED"],
    ["WC188", 409, "PURCHASE_COUPON_NOT_ALLOWED"],
    ["WC031", 409, "PURCHASE_COUPON_NOT_ALLOWED"],
    ["WC056", 409, "PURCHASE_PRODUCT_NOT_ALLOWED"],
    ["WC064", 409, "PURCHASE_PRODUCT_NOT_ALLOWED"],
    ["WC065", 409, "PURCHASE_PRODUCT_NOT_ALLOWED"],
    ["WC067", 409, "PURCHASE_PRODUCT_NOT_ALLOWED"],
    ["WC054", 400, "VALIDATION_FAILED"],
    ["WC068", 400, "VALIDATION_FAILED"],
    ["WC001", 400, "VALIDATION_FAILED"],
    ["22P02", 400, "VALIDATION_FAILED"],
  ])("RPC %s 는 %i %s 로 옮기고 키를 푼다", async (pg, status, code) => {
    kit.rpc.fn_parent_create_purchase = {
      data: null,
      error: pgError(pg, "raised"),
    };

    const r = await call("POST");

    expect([r.status, r.body.code]).toEqual([status, code]);
    expect(kit.adminCalls.map((c) => c.name)).toEqual([
      "fn_idempotency_claim",
      "fn_idempotency_release",
    ]);
  });

  test("그 밖의 RPC 오류는 500 이다", async () => {
    kit.rpc.fn_parent_create_purchase = {
      data: null,
      error: pgError("XX000", "boom"),
    };

    expect((await call("POST")).status).toBe(500);
  });

  test("본문이 올바르지 않으면 400 이고 부르지 않는다", async () => {
    const r = await call("POST", { userId: "u1" });

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
