// /api/admin/manual-refunds 계약 검증. 수동처리 환불은 관리자 본인 토큰으로 DB 함수를 부르고, 카드 환불은 토스 결제취소를 거친다.
// 토스는 api/_lib/outbound.js 를 가짜로 바꿔 부른 횟수와 요청을 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  createRecorder,
  problemCode,
  type Respond,
  type Result,
} from "../../_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  user: null as unknown,
  toss: vi.fn(),
}));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("../../_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: () => kit.user,
}));

vi.mock("../../_lib/outbound.js", () => ({
  outboundFetch: (...args: unknown[]) => kit.toss(...args),
}));

import {
  manualRefundContextSchema,
  manualRefundQuoteSchema,
} from "../../../shared/refund/manual.js";
import { app } from "../app.js";

const route = (path: string) => ({
  app,
  path: `/api/admin/manual-refunds${path}`,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let userRecorder: ReturnType<typeof createRecorder>;

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "refundRequests", level }] : [],
    tables,
  });
  userRecorder = createRecorder({}, rpcs);
  kit.user = { rpc: userRecorder.rpc };
}

const CONTEXT = {
  available: true,
  max_refund: 90000,
  order_status: "paid",
  paid_at: "2026-12-01T03:00:00+00:00",
  list_amount: 100000,
  discount_amount: 10000,
  amount: 90000,
  payer_name: "김학부모",
  student_name: "김학생",
  payer_time_zone: "Asia/Seoul",
  time_zone_missing: false,
  today_in_payer_zone: "2026-12-08",
  paid_date_in_payer_zone: "2026-12-01",
  is_virtual_account: false,
  student_paid: false,
  refund_account_hint: null,
  has_live_pass: true,
  items: [{ order_item_id: 11, name: "성장설계", live: true, revoked: false }],
};

beforeEach(() => {
  tables = {};
  rpcs = {};
  kit.toss.mockReset();
});

describe("GET /context", () => {
  const get = (orderId = "ORD-1") =>
    callRoute(route("/context"), { query: { orderId } });

  test("관리자 토큰으로 컨텍스트 함수를 부르고 결과를 그대로 돌려준다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    setup("view");

    const r = await get();

    expect(r.status).toBe(200);
    expect(manualRefundContextSchema.parse(r.body)).toEqual(CONTEXT);
    expect(userRecorder.rpcCalls).toEqual([
      { name: "fn_manual_refund_context", args: { p_order_id: "ORD-1" } },
    ]);
  });

  test("메뉴 권한이 없으면 403 이고 함수를 부르지 않는다", async () => {
    setup(null);
    const r = await get();
    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("주문이 없으면 404 ORDER_NOT_FOUND 다", async () => {
    rpcs.fn_manual_refund_context = () => ({
      data: null,
      error: { code: "WC010" },
    });
    setup();
    const r = await get();
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("ORDER_NOT_FOUND");
  });

  test("orderId 가 없으면 400 이다", async () => {
    setup();
    const r = await callRoute(route("/context"));
    expect(r.status).toBe(400);
  });
});

describe("GET /quote", () => {
  const get = (query: Record<string, string> = {}) =>
    callRoute(route("/quote"), {
      query: {
        orderId: "ORD-1",
        orderItemIds: "11,12",
        requestDate: "2026-12-05",
        ...query,
      },
    });
  const quoteRow = (refund_amount: number) => ({
    data: [{ order_id: "ORD-1", refund_amount }],
    error: null,
  });

  test("요청일 하루의 첫 순간을 결제한 회원의 시간대로 잘라 환불 계산 함수에 넘긴다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(50000);
    setup("view");

    const r = await get();

    expect(r.status).toBe(200);
    expect(manualRefundQuoteSchema.parse(r.body)).toEqual({
      calculated: 50000,
      final: 50000,
      clamped_reason: null,
      max_refund: 90000,
    });
    expect(userRecorder.rpcCalls.at(-1)).toEqual({
      name: "fn_refund_quote",
      args: {
        p_order_id: "ORD-1",
        p_order_item_ids: [11, 12],
        p_at: "2026-12-04T15:00:00.000Z",
      },
    });
  });

  test("계산값이 최대 환불 금액을 넘으면 최대 금액으로 맞추고 이유를 max 로 돌려준다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(120000);
    setup();

    const r = await get();

    expect(r.body).toEqual({
      calculated: 120000,
      final: 90000,
      clamped_reason: "max",
      max_refund: 90000,
    });
  });

  test.each(["WC060", "WC006"])(
    "이용권을 이미 거둔 항목처럼 계산 함수가 %s 로 거절하면 0원으로 돌려준다",
    async (code) => {
      rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
      rpcs.fn_refund_quote = () => ({ data: null, error: { code } });
      setup();

      const r = await get();

      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({
        calculated: 0,
        final: 0,
        clamped_reason: null,
      });
    },
  );

  test("결제한 회원의 시간대가 없으면 409 WC146 이고 계산 함수를 부르지 않는다", async () => {
    rpcs.fn_manual_refund_context = () => ({
      data: { ...CONTEXT, payer_time_zone: null, time_zone_missing: true },
      error: null,
    });
    setup();

    const r = await get();

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("WC146");
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_context",
    ]);
  });

  test("계산 함수의 알 수 없는 오류는 500 이다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => ({ data: null, error: { code: "XX000" } });
    setup();
    expect((await get()).status).toBe(500);
  });

  test.each([
    ["요청일이 없으면", { requestDate: "" }],
    ["요청일이 날짜가 아니면", { requestDate: "2026-13-40" }],
    ["항목 id 가 숫자가 아니면", { orderItemIds: "11,x" }],
  ])("%s 400 이다", async (_name, query) => {
    setup();
    expect((await get(query)).status).toBe(400);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("항목 없이도 견적을 낸다(이용권이 남은 항목이 없는 주문)", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => ({ data: null, error: { code: "WC060" } });
    setup();
    const r = await callRoute(route("/quote"), {
      query: { orderId: "ORD-1", requestDate: "2026-12-05" },
    });
    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls.at(-1)?.args).not.toHaveProperty(
      "p_order_item_ids",
    );
  });
});
