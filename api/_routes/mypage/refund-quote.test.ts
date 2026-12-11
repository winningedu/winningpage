// GET /api/mypage/refund-quote?order_id=&order_item_ids=1,2: 환불 금액 산정(fn_refund_quote)을 호출자 토큰으로 부른다.
// 옛 브라우저 호출은 rpc fn_refund_quote { p_order_id, [p_order_item_ids] } 였다. 거부 사유는 SQLSTATE(WC005, WC006, WC060)를 problem code 로 싣는다.
// 옛 호출과 다른 점: 알 수 없는 오류는 500 이다(화면이 code 로 문구를 고르고, 모르는 code 는 기본 문구다).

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
import { refundQuote } from "#api/_routes/mypage/refund-quote.js";

const app = createRootApp().route("/api/mypage/refund-quote", refundQuote);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  query = "?order_id=order_1",
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request(`/api/mypage/refund-quote${query}`, {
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

const ROW = {
  bundle_return_amount: 0,
  company_fault: false,
  coupon_restore: true,
  fee_amount: 100,
  gross_amount: 1000,
  lines: [
    {
      order_item_id: 1,
      item_name: "위닝 목표관리",
      paid_allocated: 1000,
      refund: 900,
    },
  ],
  needs_review: false,
  order_id: "order_1",
  policy_code: "period_monthly_tier",
  refund_amount: 900,
  scope: "order",
  started: true,
  terms_version: "v10",
  within_withdrawal: false,
};

const QUOTE = {
  refund_amount: 900,
  fee_amount: 100,
  gross_amount: 1000,
  policy_code: "period_monthly_tier",
  scope: "order",
  coupon_restore: true,
  lines: ROW.lines,
};

const sqlError = (code: string) => Object.assign(new Error(code), { code });

describe("GET /api/mypage/refund-quote", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", "?order_id=order_1", {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("주문 번호만 주면 옛 호출과 같은 인자로 주문 전체를 산정한다", async () => {
    kit.rpc.fn_refund_quote = { data: [ROW], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual(QUOTE);
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_refund_quote",
        args: { p_order_id: "order_1" },
        chain: [],
      },
    ]);
  });

  test("항목 번호를 주면 p_order_item_ids 로 부분 산정한다", async () => {
    kit.rpc.fn_refund_quote = { data: [ROW], error: null };

    const r = await call("GET", "?order_id=order_1&order_item_ids=1,2");

    expect(r.status).toBe(200);
    expect(kit.calls[0]?.args).toEqual({
      p_order_id: "order_1",
      p_order_item_ids: [1, 2],
    });
  });

  test("주문 번호가 없으면 400 이고 부르지 않는다", async () => {
    const r = await call("GET", "");

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("항목 번호가 숫자 목록이 아니면 400 이다", async () => {
    const r = await call("GET", "?order_id=order_1&order_item_ids=a,b");

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test.each([
    ["WC005", 403],
    ["WC006", 409],
    ["WC060", 409],
  ])(
    "함수가 %s 로 거부하면 %i 이고 같은 code 를 싣는다",
    async (code, status) => {
      kit.rpc.fn_refund_quote = { data: null, error: sqlError(code) };

      const r = await call("GET");

      expect(r.status).toBe(status);
      expect(r.body.code).toBe(code);
    },
  );

  test("알 수 없는 오류는 500 이다", async () => {
    kit.rpc.fn_refund_quote = { data: null, error: sqlError("XX000") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("산정 행이 비어 오면 500 이다", async () => {
    kit.rpc.fn_refund_quote = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
