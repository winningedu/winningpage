// /api/admin/sales-adjustments 계약 검증. 매출조정과 매출취소는 관리자 본인 토큰으로 DB 함수를 부른다.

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
}));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("../../_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: () => kit.user,
}));

import { app } from "../app.js";

const route = (path: string) => ({
  app,
  path: `/api/admin/sales-adjustments${path}`,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let userRecorder: ReturnType<typeof createRecorder>;

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "revenue", level }] : [],
    tables,
  });
  userRecorder = createRecorder({}, rpcs);
  kit.user = { rpc: userRecorder.rpc };
}

const fails = (code: string) => () => ({
  data: null,
  error: { code, message: code },
});

beforeEach(() => {
  tables = {};
  rpcs = {};
});

describe("POST / 매출조정", () => {
  const BODY = {
    orderItemId: 11,
    type: "업무실수",
    beforeAmount: 90000,
    afterAmount: 70000,
    detail: "  금액을 잘못 받았습니다.  ",
  };
  const ROW = {
    id: 3,
    order_id: "ORD-1",
    order_item_id: 11,
    adjust_type: "업무실수",
    before_paid: 90000,
    after_paid: 70000,
    detail: "금액을 잘못 받았습니다.",
    processor_name: "관리자",
    created_at: "2026-12-11T03:00:00+00:00",
  };
  const post = (body: unknown = BODY, headers?: Record<string, string>) =>
    callRoute(route(""), { method: "POST", body, headers });

  test("관리자 토큰으로 조정 함수를 부르고 만든 조정을 201 로 돌려준다", async () => {
    rpcs.fn_adjust_sale = () => ({ data: ROW, error: null });
    setup();

    const r = await post();

    expect(r.status).toBe(201);
    expect(r.body).toEqual(ROW);
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_adjust_sale",
        args: {
          p_order_item_id: 11,
          p_type: "업무실수",
          p_before_amount: 90000,
          p_after_amount: 70000,
          p_detail: "금액을 잘못 받았습니다.",
        },
      },
    ]);
  });

  test("처리자명을 적으면 함께 보낸다", async () => {
    rpcs.fn_adjust_sale = () => ({ data: ROW, error: null });
    setup();

    await post({ ...BODY, processorName: " 김담당 " });

    expect(userRecorder.rpcCalls[0]?.args.p_processor).toBe("김담당");
  });

  test.each([
    ["세부 내용이 비었으면", { ...BODY, detail: "   " }],
    ["조정 후 금액이 없으면", { ...BODY, afterAmount: undefined }],
    ["조정 후 금액이 음수면", { ...BODY, afterAmount: -1 }],
    ["조정 후 금액이 숫자가 아니면", { ...BODY, afterAmount: "칠만원" }],
  ])("%s 400 이고 함수를 부르지 않는다", async (_name, body) => {
    setup();

    const r = await post(body);

    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    const { errors } = r.body as { errors: { message: string }[] };
    expect(errors.map((error) => error.message)).toContain(
      "조정 후 금액과 세부 내용을 입력해주세요.",
    );
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test("Idempotency-Key 가 없으면 400 이다", async () => {
    setup();

    const r = await post(BODY, { "idempotency-key": "" });

    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test("매출내역 수정 권한이 없으면 403 이다", async () => {
    setup("view");

    const r = await post();

    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test.each([
    ["WC180", 409, "SALE_ALREADY_CANCELLED"],
    ["WC181", 409, "SALE_AMOUNT_CHANGED"],
    ["WC010", 404, "ORDER_NOT_FOUND"],
    ["42501", 403, "FORBIDDEN"],
    ["XX000", 500, "INTERNAL_ERROR"],
  ])("함수 오류 %s 는 %i %s 다", async (sqlstate, status, code) => {
    rpcs.fn_adjust_sale = fails(sqlstate);
    setup();

    const r = await post();

    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(code);
  });
});

describe("POST /cancellations 매출취소", () => {
  const BODY = {
    orderId: "ORD-1",
    type: "특수사항",
    detail: " 결제 착오입니다. ",
    refundNeeded: true,
  };
  const ROW = {
    order_id: "ORD-1",
    amount: 90000,
    cancel_type: "특수사항",
    detail: "결제 착오입니다.",
    processor_name: "관리자",
    created_at: "2026-12-11T03:00:00+00:00",
    refund_request_id: 7,
  };
  const post = (body: unknown = BODY, headers?: Record<string, string>) =>
    callRoute(route("/cancellations"), { method: "POST", body, headers });

  test("관리자 토큰으로 취소 함수를 부르고 만든 취소를 201 로 돌려준다", async () => {
    rpcs.fn_cancel_sale = () => ({ data: ROW, error: null });
    setup();

    const r = await post();

    expect(r.status).toBe(201);
    expect(r.body).toEqual(ROW);
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_cancel_sale",
        args: {
          p_order_id: "ORD-1",
          p_type: "특수사항",
          p_detail: "결제 착오입니다.",
          p_refund_needed: true,
        },
      },
    ]);
  });

  test("처리자명을 적으면 함께 보낸다", async () => {
    rpcs.fn_cancel_sale = () => ({ data: ROW, error: null });
    setup();

    await post({ ...BODY, processorName: " 김담당 " });

    expect(userRecorder.rpcCalls[0]?.args.p_processor).toBe("김담당");
  });

  test.each([
    ["세부 내용이 비었으면", { ...BODY, detail: "  " }],
    ["세부 내용이 없으면", { ...BODY, detail: undefined }],
  ])("%s 400 이고 함수를 부르지 않는다", async (_name, body) => {
    setup();

    const r = await post(body);

    expect(r.status).toBe(400);
    const { errors } = r.body as { errors: { message: string }[] };
    expect(errors.map((error) => error.message)).toContain(
      "세부 내용을 입력해주세요.",
    );
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test("고객 환불 필요 여부를 고르지 않으면 400 이다", async () => {
    setup();

    const r = await post({ ...BODY, refundNeeded: undefined });

    expect(r.status).toBe(400);
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test("Idempotency-Key 가 없으면 400 이다", async () => {
    setup();

    const r = await post(BODY, { "idempotency-key": "" });

    expect(problemCode(r.body)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test("매출내역 수정 권한이 없으면 403 이다", async () => {
    setup("view");

    const r = await post();

    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test.each([
    ["WC180", 409, "SALE_ALREADY_CANCELLED"],
    ["WC183", 409, "REFUND_REQUEST_OPEN"],
    ["WC184", 409, "NOTHING_TO_REFUND"],
    ["WC010", 404, "ORDER_NOT_FOUND"],
  ])("함수 오류 %s 는 %i %s 다", async (sqlstate, status, code) => {
    rpcs.fn_cancel_sale = fails(sqlstate);
    setup();

    const r = await post();

    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(code);
  });
});
