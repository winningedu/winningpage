// POST /api/checkout/parent-create-enrollment: 학부모가 학생이 신청한 것과 다른 상품으로 새 결제 요청을 만든다(원 주문은 자동 대체).
// fn_parent_create_enrollment 를 호출자 토큰으로 부른다. 주문과 상품 행을 새로 만들므로 Idempotency-Key 가 필수다.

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

const vaCancel = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("#api/_lib/payment/virtualAccountCancel.js", () => ({
  cancelVirtualAccountAfterClose: vaCancel,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { parentCreateEnrollment } from "#api/_routes/checkout/parent-create-enrollment.js";

const app = createRootApp().route(
  "/api/checkout/parent-create-enrollment",
  parentCreateEnrollment,
);

const KEY = "5b3f0f6e-6d3f-4a43-8d5f-0f2c1b0f9a11";
const AUTH = {
  authorization: `Bearer ${GOOD_TOKEN}`,
  "idempotency-key": KEY,
  "x-time-zone": "Europe/Paris", // tz-literal-ok: 테스트가 보내는 브라우저 시간대 값
};
const BODY = { originalOrderId: "o1", productIds: ["p1", "p2"] };

const call = async (
  method: string,
  body: unknown = BODY,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/checkout/parent-create-enrollment", {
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

const ROW = { order_id: "o2", amount: 20000, discount_amount: 0 };

describe("POST /api/checkout/parent-create-enrollment", () => {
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

  test("호출자 토큰으로 원 주문 id 와 상품 id 를 { product_id } 목록으로 넘기고 행 목록을 돌려준다", async () => {
    kit.rpc.fn_parent_create_enrollment = { data: [ROW], error: null };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_parent_create_enrollment",
        args: {
          p_original_order_id: "o1",
          p_items: [{ product_id: "p1" }, { product_id: "p2" }],
        },
        chain: [],
      },
    ]);
  });

  test("첫 요청은 키를 잡고 2xx 응답을 저장하며, 끝난 키는 저장한 응답을 돌려주고 주문을 다시 만들지 않는다", async () => {
    kit.rpc.fn_parent_create_enrollment = { data: [ROW], error: null };
    await call("POST");
    expect(kit.adminCalls.map((c) => c.name)).toEqual([
      "fn_idempotency_claim",
      "fn_idempotency_complete",
    ]);

    kit.reset();
    kit.claim = { state: "done", status: 200, body: { items: [ROW] } };
    const replay = await call("POST");

    expect(replay.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([]);
  });

  test.each([
    ["WC051", 404, "ORDER_NOT_FOUND"],
    ["WC052", 403, "NOT_ORDER_PARENT"],
    ["WC053", 409, "ORDER_NOT_PENDING"],
    ["WC060", 409, "PAYMENT_IN_PROGRESS"],
  ])("RPC %s 는 %i %s 로 옮기고 키를 푼다", async (pg, status, code) => {
    kit.rpc.fn_parent_create_enrollment = {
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

  test("그 밖의 RPC 오류(상품 없음, 연결 없음 등)는 500 이다", async () => {
    kit.rpc.fn_parent_create_enrollment = {
      data: null,
      error: pgError("WC056", "invalid_products"),
    };

    expect((await call("POST")).status).toBe(500);
  });

  test("본문이 올바르지 않으면 400 이고 부르지 않는다", async () => {
    const r = await call("POST", { originalOrderId: "o1" });

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});

// 대체로 닫힌 원 주문에 미입금 가상계좌가 남아 있으면 토스에서 취소한다(사용자 결정 2026-12-07). 실패해도 응답은 그대로다.
describe("대체 뒤 원 주문의 가상계좌 취소", () => {
  beforeEach(() => vaCancel.mockClear());

  test("새 결제 요청을 만들면 원 주문의 가상계좌 취소를 부른다", async () => {
    kit.rpc.fn_parent_create_enrollment = { data: [ROW], error: null };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(vaCancel).toHaveBeenCalledWith(expect.anything(), "o1");
  });

  test("RPC 가 실패하면 부르지 않는다", async () => {
    kit.rpc.fn_parent_create_enrollment = {
      data: null,
      error: pgError("WC053", "raised"),
    };

    await call("POST");

    expect(vaCancel).not.toHaveBeenCalled();
  });
});
