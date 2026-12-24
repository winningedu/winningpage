// POST /api/mypage/refund-request: 환불 신청(fn_request_refund)을 호출자 토큰으로 부른다.
// 옛 브라우저 호출은 rpc fn_request_refund { p_order_id, p_reason, [p_order_item_ids], [p_refund_bank, p_refund_account, p_refund_holder] } 였다.
// 금액은 받지 않는다(함수가 fn_refund_quote 로 다시 산정해 기록한다).
//
// 옛 호출과 다른 점
//   - 요청 형식이 틀리면 400 VALIDATION_FAILED(인증이 먼저다). 옛 RPC 는 형식 판정을 하지 않았다.
//   - 거부 사유는 problem 바디의 code(WC005 등)로 온다. 알 수 없는 오류는 500 이다.
//   - Idempotency-Key 를 받지 않는다: 이 함수는 돈, 회차, 쿠폰을 바꾸지 않고 환불 신청 행 하나를 만든다. 같은 주문의 열린 신청이 있으면
//     함수가 advisory lock 아래에서 WC007 로 막으므로 재전송이 두 번째 신청을 만들 수 없다(DB 가드가 멱등 장치다).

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
import { refundRequest } from "#api/_routes/mypage/refund-request.js";

const app = createRootApp().route("/api/mypage/refund-request", refundRequest);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/mypage/refund-request", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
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
  id: 7,
  order_id: "order_1",
  status: "requested",
  approval_status: "requested",
  amount: 900,
  reason: "단순 변심",
};

const sqlError = (code: string) => Object.assign(new Error(code), { code });

describe("POST /api/mypage/refund-request", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("POST", { order_id: "order_1", reason: "x" }, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("주문 전체 신청은 옛 호출과 같은 인자(주문, 사유)만 보낸다", async () => {
    kit.rpc.fn_request_refund = { data: ROW, error: null };

    const r = await call("POST", { order_id: "order_1", reason: "단순 변심" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      id: 7,
      order_id: "order_1",
      status: "requested",
      approval_status: "requested",
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_request_refund",
        args: { p_order_id: "order_1", p_reason: "단순 변심" },
        chain: [],
      },
    ]);
  });

  test("일부 항목과 환불계좌를 함께 보내면 그대로 넘긴다", async () => {
    kit.rpc.fn_request_refund = { data: ROW, error: null };

    const r = await call("POST", {
      order_id: "order_1",
      reason: "단순 변심",
      order_item_ids: [1, 2],
      refund_bank: "국민",
      refund_account: "123456",
      refund_holder: "홍길동",
    });

    expect(r.status).toBe(200);
    expect(kit.calls[0]?.args).toEqual({
      p_order_id: "order_1",
      p_reason: "단순 변심",
      p_order_item_ids: [1, 2],
      p_refund_bank: "국민",
      p_refund_account: "123456",
      p_refund_holder: "홍길동",
    });
  });

  test("학생 명의 계좌가 없다는 표시는 p_account_parent_named 로 넘긴다", async () => {
    kit.rpc.fn_request_refund = { data: ROW, error: null };

    await call("POST", {
      order_id: "order_1",
      reason: "단순 변심",
      account_parent_named: true,
    });

    expect(kit.calls[0]?.args).toEqual({
      p_order_id: "order_1",
      p_reason: "단순 변심",
      p_account_parent_named: true,
    });
  });

  test("사유가 비면 400 이고 부르지 않는다", async () => {
    const r = await call("POST", { order_id: "order_1", reason: "" });

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("알 수 없는 칸이 있으면 400 이다(금액을 보내도 받지 않는다)", async () => {
    const r = await call("POST", {
      order_id: "order_1",
      reason: "x",
      amount: 1,
    });

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test.each([
    ["WC005", 403],
    ["WC006", 409],
    ["WC007", 409],
    ["WC037", 409],
    ["WC057", 409],
    ["WC058", 400],
    ["WC060", 409],
    ["WC061", 409],
    ["WC131", 409],
  ])(
    "함수가 %s 로 거부하면 %i 이고 같은 code 를 싣는다",
    async (code, status) => {
      kit.rpc.fn_request_refund = { data: null, error: sqlError(code) };

      const r = await call("POST", { order_id: "order_1", reason: "x" });

      expect(r.status).toBe(status);
      expect(r.body.code).toBe(code);
    },
  );

  test("알 수 없는 오류는 500 이다", async () => {
    kit.rpc.fn_request_refund = { data: null, error: sqlError("XX000") };

    const r = await call("POST", { order_id: "order_1", reason: "x" });

    expect(r.status).toBe(500);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("POST");
  });
});
