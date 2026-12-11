// POST /api/checkout/respond-enrollment: 학부모가 학생의 결제 요청을 수락(쿠폰 확정)하거나 반려한다. fn_respond_enrollment 를 호출자 토큰으로 부른다.
// 수락은 쿠폰 사용을 확정하므로 Idempotency-Key 가 필수다.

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
import { respondEnrollment } from "#api/_routes/checkout/respond-enrollment.js";

const app = createRootApp().route(
  "/api/checkout/respond-enrollment",
  respondEnrollment,
);

const KEY = "5b3f0f6e-6d3f-4a43-8d5f-0f2c1b0f9a11";
const AUTH = {
  authorization: `Bearer ${GOOD_TOKEN}`,
  "idempotency-key": KEY,
  "x-time-zone": "Europe/Paris", // tz-literal-ok: 테스트가 보내는 브라우저 시간대 값
};
const NO_ZONE = {
  authorization: `Bearer ${GOOD_TOKEN}`,
  "idempotency-key": KEY,
};
const APPROVE = { orderId: "o1", approve: true, couponIds: ["c1", "c2"] };
const REJECT = { orderId: "o1", approve: false, rejectReason: "잘못 신청" };

const call = async (
  method: string,
  body: unknown = APPROVE,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/checkout/respond-enrollment", {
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
  status: "pending",
  approval_status: "approved",
  amount: 9000,
  discount_amount: 1000,
  applied_coupon_ids: ["c1"],
  skipped_coupon_ids: ["c2"],
};

describe("POST /api/checkout/respond-enrollment", () => {
  test("토큰이 없으면 401 이고 키도 RPC 도 건드리지 않는다", async () => {
    const r = await call("POST", APPROVE, { "idempotency-key": KEY });

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
    expect(kit.adminCalls).toEqual([]);
  });

  test("Idempotency-Key 가 없으면 400 IDEMPOTENCY_KEY_REQUIRED 이고 수락하지 않는다", async () => {
    const r = await call("POST", APPROVE, {
      authorization: `Bearer ${GOOD_TOKEN}`,
    });

    expect(r.status).toBe(400);
    expect(r.body.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(kit.calls).toEqual([]);
  });

  test("수락은 호출자 토큰으로 주문, 승인, 쿠폰 id 를 넘기고 반려 사유 인자는 넘기지 않는다", async () => {
    kit.rpc.fn_respond_enrollment = { data: [ROW], error: null };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_respond_enrollment",
        args: { p_order_id: "o1", p_approve: true, p_coupon_ids: ["c1", "c2"] },
        chain: [],
      },
    ]);
  });

  test("수락은 X-Time-Zone 이 없으면 400 TIME_ZONE_REQUIRED 이고 RPC 를 부르지 않는다", async () => {
    const r = await call("POST", APPROVE, NO_ZONE);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "TIME_ZONE_REQUIRED" });
    expect(kit.calls).toEqual([]);
  });

  test("반려는 X-Time-Zone 이 없어도 처리한다", async () => {
    kit.rpc.fn_respond_enrollment = {
      data: [{ ...ROW, approval_status: "rejected", status: "canceled" }],
      error: null,
    };

    const r = await call("POST", REJECT, NO_ZONE);

    expect(r.status).toBe(200);
  });

  test("반려는 사유를 넘기고 쿠폰 인자는 넘기지 않는다", async () => {
    kit.rpc.fn_respond_enrollment = {
      data: [{ ...ROW, approval_status: "rejected", status: "canceled" }],
      error: null,
    };

    const r = await call("POST", REJECT);

    expect(r.status).toBe(200);
    expect(kit.calls[0]?.args).toEqual({
      p_order_id: "o1",
      p_approve: false,
      p_reject_reason: "잘못 신청",
    });
  });

  test("첫 요청은 키를 잡고 2xx 응답을 저장한다", async () => {
    kit.rpc.fn_respond_enrollment = { data: [ROW], error: null };

    await call("POST");

    expect(kit.adminCalls.map((c) => c.name)).toEqual([
      "fn_idempotency_claim",
      "fn_idempotency_complete",
    ]);
    expect(kit.adminCalls[0]?.args).toMatchObject({
      p_user: "me",
      p_route: "POST /api/checkout/respond-enrollment",
      p_key: KEY,
    });
  });

  test("끝난 키로 다시 보내면 저장한 응답을 돌려주고 수락을 다시 부르지 않는다", async () => {
    kit.claim = { state: "done", status: 200, body: { items: [ROW] } };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW] });
    expect(kit.calls).toEqual([]);
  });

  test("처리 중인 키는 409, 다른 본문의 키는 422 다", async () => {
    kit.claim = { state: "in_flight" };
    const inFlight = await call("POST");
    kit.claim = { state: "mismatch" };
    const mismatch = await call("POST");

    expect([inFlight.status, inFlight.body.code]).toEqual([
      409,
      "IDEMPOTENCY_KEY_IN_FLIGHT",
    ]);
    expect([mismatch.status, mismatch.body.code]).toEqual([
      422,
      "IDEMPOTENCY_KEY_MISMATCH",
    ]);
    expect(kit.calls).toEqual([]);
  });

  test.each([
    ["WC021", 404, "ORDER_NOT_FOUND"],
    ["WC022", 403, "NOT_ORDER_PARENT"],
    ["WC023", 409, "ORDER_NOT_PENDING"],
    ["WC040", 409, "ORDER_NOT_PENDING"],
    ["WC060", 409, "PAYMENT_IN_PROGRESS"],
    ["WC025", 400, "REJECT_REASON_REQUIRED"],
  ])("RPC %s 는 %i %s 로 옮기고 키를 푼다", async (pg, status, code) => {
    kit.rpc.fn_respond_enrollment = {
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

  test("그 밖의 RPC 오류는 500 이고 키를 저장한다", async () => {
    kit.rpc.fn_respond_enrollment = {
      data: null,
      error: pgError("WC031", "coupon_per_user_cap_exceeded"),
    };

    const r = await call("POST");

    expect(r.status).toBe(500);
    expect(kit.adminCalls.map((c) => c.name)).toEqual([
      "fn_idempotency_claim",
      "fn_idempotency_complete",
    ]);
  });

  test("본문이 올바르지 않으면 400 이고 부르지 않는다", async () => {
    const r = await call("POST", { orderId: "o1" });

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});

// 반려로 닫힌 주문에 미입금 가상계좌가 남아 있으면 토스에서 취소한다(사용자 결정 2026-12-07). 실패해도 반려 응답은 그대로다.
describe("반려 뒤 가상계좌 취소", () => {
  beforeEach(() => vaCancel.mockClear());

  test("반려가 성공하면 그 주문의 가상계좌 취소를 부른다", async () => {
    kit.rpc.fn_respond_enrollment = {
      data: [{ ...ROW, status: "canceled", approval_status: "rejected" }],
      error: null,
    };

    const r = await call("POST", REJECT);

    expect(r.status).toBe(200);
    expect(vaCancel).toHaveBeenCalledWith(expect.anything(), "o1");
  });

  test("수락이나 실패한 반려는 부르지 않는다", async () => {
    kit.rpc.fn_respond_enrollment = { data: [ROW], error: null };
    await call("POST", APPROVE);
    kit.rpc.fn_respond_enrollment = {
      data: null,
      error: pgError("WC040", "raised"),
    };
    await call("POST", REJECT);

    expect(vaCancel).not.toHaveBeenCalled();
  });
});
