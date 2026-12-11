// /api/admin/sales-adjustments 계약 검증. 매출조정과 매출취소는 관리자 본인 토큰으로 DB 함수를 부른다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createAdminFake,
  createRecorder,
  firstQuery,
  problemCode,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  user: null as unknown,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: () => kit.user,
}));

import { app } from "#api/_routes/app.js";

const route = (path: string) => ({
  app,
  path: `/api/admin/sales-adjustments${path}`,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let userRecorder: ReturnType<typeof createRecorder>;

function setup(level: string | null = "edit", key = "salesAdjust") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: key, level }] : [],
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
    callRoute(route(""), {
      method: "POST",
      body,
      ...(headers ? { headers } : {}),
    });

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

  test("매출조정/매출취소 수정 권한이 없으면 403 이다", async () => {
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
    callRoute(route("/cancellations"), {
      method: "POST",
      body,
      ...(headers ? { headers } : {}),
    });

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

  test("매출조정/매출취소 수정 권한이 없으면 403 이다", async () => {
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

describe("GET / 조정 등록 명단", () => {
  const record = (id: number) => ({
    id,
    created_at: "2026-12-11T03:00:00+00:00",
    order_id: "ORD-1",
    adjust_type: "업무실수",
    before_paid: 90000,
    after_paid: 70000,
    detail: "금액 정정",
    processor_name: "관리자",
    orders: { student: { name: "김학생" } },
  });
  const get = () => callRoute(route(""), {});

  test("보기 권한으로 새 조정부터 수강자명을 붙여 돌려준다", async () => {
    tables.sale_adjustments = () => ({ data: [record(3)], error: null });
    setup("view");

    const r = await get();

    expect(r.status).toBe(200);
    const { orders: _orders, ...row } = record(3);
    expect(r.body).toEqual({ items: [{ ...row, student_name: "김학생" }] });
    const query = firstQuery(kit.admin as never, "sale_adjustments");
    expect(argsOf(query, "order")).toEqual(["id", { ascending: false }]);
  });

  test("1000행이 넘으면 끝까지 읽는다", async () => {
    tables.sale_adjustments = (query) => {
      const [from] = argsOf(query, "range") as [number, number];
      const size = from === 0 ? 1000 : 1;
      return {
        data: Array.from({ length: size }, (_, i) => record(from + i + 1)),
        error: null,
      };
    };
    setup("view");

    const r = await get();

    expect((r.body as { items: unknown[] }).items).toHaveLength(1001);
  });

  test("매출조정/매출취소 권한이 없으면 403 이다", async () => {
    setup(null);

    expect((await get()).status).toBe(403);
  });

  test("매출/환불 관리 수정 권한만으로는 403 이다", async () => {
    setup("edit", "revenue");

    expect((await get()).status).toBe(403);
  });
});

describe("GET /cancellations 매출 취소 명단", () => {
  const record = {
    order_id: "ORD-1",
    created_at: "2026-12-11T03:00:00+00:00",
    cancel_type: "특수사항",
    amount: 90000,
    detail: "결제 착오",
    processor_name: "관리자",
  };
  const get = () => callRoute(route("/cancellations"), {});

  test("새 취소부터 수강자명과 카드 승인번호를 붙여 돌려준다", async () => {
    tables.sale_cancellations = () => ({
      data: [
        {
          ...record,
          orders: { approve_no: "30123456", student: { name: "김학생" } },
        },
        {
          ...record,
          order_id: "ORD-2",
          orders: { approve_no: null, student: null },
        },
      ],
      error: null,
    });
    setup("view");

    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        { ...record, student_name: "김학생", approve_no: "30123456" },
        { ...record, order_id: "ORD-2", student_name: null, approve_no: null },
      ],
    });
    const query = firstQuery(kit.admin as never, "sale_cancellations");
    expect(argsOf(query, "order")).toEqual([
      "created_at",
      { ascending: false },
    ]);
  });

  test("읽기에 실패하면 500 이다", async () => {
    tables.sale_cancellations = () => ({ data: null, error: { message: "x" } });
    setup("view");

    expect((await get()).status).toBe(500);
  });
});
