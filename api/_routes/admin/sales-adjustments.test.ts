// /api/admin/sales-adjustments 계약 검증. 매출조정과 매출취소는 관리자 본인 토큰으로 DB 함수를 부른다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  createRecorder,
  firstQuery,
  problemCode,
  queriesOn,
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

  test("알 수 없는 함수 오류는 매출 취소를 처리하지 못했다고 알린다", async () => {
    rpcs.fn_cancel_sale = fails("XX000");
    setup();

    const r = await post();

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ detail: "매출 취소를 처리하지 못했어요." });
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

    const r = await get();

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({
      detail: "매출 취소 명단을 불러오지 못했어요.",
    });
  });
});

describe("GET /targets 대상 조회", () => {
  const row = (id: number, patch: Record<string, unknown> = {}) => ({
    order_item_id: id,
    order_id: "ORD-1",
    approve_no: "30123456",
    student_name: "김학생",
    item_name: "[이용권] 학습진단",
    paid_at: "2026-12-11T01:00:00+00:00",
    paid_amount: 90000,
    status_word: "결제완료",
    ...patch,
  });
  const get = (q: string) =>
    callRoute(route(`/targets?q=${encodeURIComponent(q)}`), {});
  const query = () => firstQuery(kit.admin as never, "admin_revenue_items");

  test("수강자명, 주문번호, 승인번호로 찾아 대상 정보와 취소 여부를 돌려준다", async () => {
    tables.admin_revenue_items = () => ({
      data: [row(11), row(12, { order_id: "ORD-2", status_word: "매출취소" })],
      error: null,
    });
    setup("view");

    const r = await get(" 김학생 ");

    expect(r.status).toBe(200);
    const { status_word: _word, ...target } = row(11);
    expect(r.body).toEqual({
      items: [
        { ...target, cancelled: false },
        { ...target, order_item_id: 12, order_id: "ORD-2", cancelled: true },
      ],
      truncated: false,
    });
    expect(argsOf(query(), "or")).toEqual([
      "student_name.ilike.%김학생%,order_id.ilike.%김학생%,approve_no.ilike.%김학생%",
    ]);
    expect(argsOf(query(), "in")).toEqual([
      "order_status",
      ["paid", "refunded"],
    ]);
  });

  test("필터 문법 문자는 걷어내고 와일드카드는 글자로 찾는다", async () => {
    tables.admin_revenue_items = () => ({ data: [], error: null });
    setup("view");

    await get('a%,b_(*)"\\');

    expect(argsOf(query(), "or")).toEqual([
      "student_name.ilike.%a\\%b\\_%,order_id.ilike.%a\\%b\\_%,approve_no.ilike.%a\\%b\\_%",
    ]);
  });

  test("걷어내고 남는 글자가 없으면 읽지 않고 빈 결과다", async () => {
    const read = vi.fn(() => ({ data: [], error: null }));
    tables.admin_revenue_items = read;
    setup("view");

    const r = await get(",()*");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [], truncated: false });
    expect(read).not.toHaveBeenCalled();
  });

  // #708 (a) 대상 조회는 검색어마다 결과를 자른다. 한도는 학생 검색 등 다른 관리자 검색과 같은 20이다.
  test("한 번에 한도보다 한 줄 많은 21줄까지만 읽고 한 번에 다 긁지 않는다", async () => {
    tables.admin_revenue_items = () => ({ data: [], error: null });
    setup("view");

    await get("ORD");

    expect(argsOf(query(), "limit")).toEqual([21]);
    expect(argsOf(query(), "range")).toBeUndefined();
  });

  test("한도 이하로 찾으면 그대로 돌려주고 잘렸다고 하지 않는다", async () => {
    tables.admin_revenue_items = () => ({
      data: Array.from({ length: 20 }, (_, i) =>
        row(i + 1, { order_id: `ORD-${i + 1}` }),
      ),
      error: null,
    });
    setup("view");

    const r = await get("ORD");

    const body = r.body as { items: unknown[]; truncated: boolean };
    expect(body.items).toHaveLength(20);
    expect(body.truncated).toBe(false);
    expect(queriesOn(kit.admin as never, "admin_revenue_items")).toHaveLength(
      1,
    );
  });

  test("한도를 넘으면 앞 20건 주문의 줄을 모두 싣고 잘렸다고 알린다", async () => {
    const found = Array.from({ length: 21 }, (_, i) =>
      row(i + 1, { order_id: `ORD-${i + 1}` }),
    );
    tables.admin_revenue_items = (current) =>
      argsOf(current, "limit")
        ? { data: found, error: null }
        : {
            // 앞 20건 주문의 줄은 21번째 줄과 같은 주문의 다른 줄까지 빠짐없이 온다.
            data: [...found.slice(0, 20), row(99, { order_id: "ORD-20" })],
            error: null,
          };
    setup("view");

    const r = await get("ORD");

    const body = r.body as {
      items: { order_item_id: number; order_id: string }[];
      truncated: boolean;
    };
    expect(body.truncated).toBe(true);
    expect(body.items).toHaveLength(21);
    expect(body.items.map((item) => item.order_id)).not.toContain("ORD-21");
    const [, followUp] = queriesOn(kit.admin as never, "admin_revenue_items");
    expect(
      callsOf(followUp as never, "in").map((call) => call.args),
    ).toContainEqual([
      "order_id",
      found.slice(0, 20).map((item) => item.order_id),
    ]);
  });

  test("한 주문이 한도 경계에 걸려도 그 주문의 줄은 쪼개지지 않는다", async () => {
    // 20번째와 21번째 줄이 같은 주문이다. 앞 20줄만 자르면 그 주문의 합계가 틀어진다.
    const found = Array.from({ length: 21 }, (_, i) =>
      row(i + 1, { order_id: `ORD-${Math.min(i + 1, 20)}` }),
    );
    tables.admin_revenue_items = () => ({ data: found, error: null });
    setup("view");

    const r = await get("ORD");

    const body = r.body as { items: unknown[]; truncated: boolean };
    expect(body.items).toHaveLength(21);
    expect(body.truncated).toBe(true);
  });

  test("검색어는 100자까지다", async () => {
    setup("view");

    const r = await get("가".repeat(101));

    expect(r.status).toBe(400);
  });

  test("검색어가 비면 400 이다", async () => {
    setup("view");

    const r = await get("   ");

    expect(r.status).toBe(400);
    const { errors } = r.body as { errors: { message: string }[] };
    expect(errors.map((error) => error.message)).toContain(
      "이름, 주문번호 또는 승인번호를 입력해주세요.",
    );
  });

  test("매출/환불 관리 수정 권한만으로는 403 이다", async () => {
    setup("edit", "revenue");

    expect((await get("김")).status).toBe(403);
  });
});
