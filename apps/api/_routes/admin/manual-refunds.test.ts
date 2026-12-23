// /api/admin/manual-refunds 계약 검증. 수동처리 환불은 관리자 본인 토큰으로 DB 함수를 부르고, 카드 환불은 토스 결제취소를 거친다.
// 토스는 apps/api/_lib/outbound.js 를 가짜로 바꿔 부른 횟수와 요청을 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  createRecorder,
  problemCode,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  user: null as unknown,
  toss: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: () => kit.user,
}));

vi.mock("#api/_lib/outbound.js", () => ({
  outboundFetch: (...args: unknown[]) => kit.toss(...args),
}));

import {
  manualRefundContextSchema,
  manualRefundQuoteSchema,
  manualRefundRowSchema,
} from "@winning/shared/refund/manual.js";
import { app } from "#api/_routes/app.js";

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
  payer_phone: null,
  cash_allowed: false,
  items: [
    {
      order_item_id: 11,
      name: "성장설계",
      live: true,
      revoked: false,
      pass_usage: null,
      components: [
        { grant_id: "9b2c7a3e-1111-4c2d-9a10-000000000001", name: "성장설계" },
      ],
    },
  ],
};

const GRANT_A = "9b2c7a3e-1111-4c2d-9a10-000000000001";
const GRANT_B = "9b2c7a3e-1111-4c2d-9a10-000000000002";

const quoteRow = (refund_amount: number) => ({
  data: [{ order_id: "ORD-1", refund_amount, within_withdrawal: false }],
  error: null,
});

beforeEach(() => {
  tables = {};
  rpcs = {
    fn_manual_refund_cash_allowed: () => ({ data: false, error: null }),
  };
  kit.toss.mockReset();
});

describe("GET /context", () => {
  const get = (orderId = "ORD-1") =>
    callRoute(route("/context"), { query: { orderId } });

  test("항목마다 이용권의 사용 횟수와 유효기간을 붙인다(REV-01-2#2)", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    tables.program_access_grants = () => ({
      data: [
        {
          order_item_id: 11,
          granted_sessions: 20,
          granted_months: 1,
          validity_days: null,
          paid_amount: 90000,
          revoked_at: null,
          order_items: { list_price: 100000 },
          performance_credit_ledger: [{ delta: -3 }],
        },
      ],
      error: null,
    });
    setup();

    const r = await get();

    expect(
      manualRefundContextSchema.parse(r.body).items[0]?.pass_usage,
    ).toEqual({ used: 3, total: 20, months: 1, days: null });
  });

  test("관리자 토큰으로 컨텍스트 함수를 부르고 결과를 그대로 돌려준다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    setup();

    const r = await get();

    expect(r.status).toBe(200);
    expect(manualRefundContextSchema.parse(r.body)).toEqual(CONTEXT);
    expect(userRecorder.rpcCalls).toEqual([
      { name: "fn_manual_refund_context", args: { p_order_id: "ORD-1" } },
      {
        name: "fn_manual_refund_cash_allowed",
        args: { p_order_id: "ORD-1" },
      },
    ]);
  });

  test.each([true, false])(
    "현금 환급을 고를 수 있는지는 DB 판정 %s 를 그대로 싣는다(REV-01-2#7)",
    async (allowed) => {
      rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
      rpcs.fn_manual_refund_cash_allowed = () => ({
        data: allowed,
        error: null,
      });
      setup();

      const r = await get();

      expect(manualRefundContextSchema.parse(r.body).cash_allowed).toBe(
        allowed,
      );
    },
  );

  // 학생이 결제한 주문을 학부모 명의 계좌로 환불받는 현금 전용 건은 송금 전에 결제한 학생에게 전화로 확인한다. 그때만 휴대폰을 내려준다.
  test.each([
    [
      { student_paid: true, parent_named: true },
      "010-1234-5678",
      "010-1234-5678",
    ],
    [{ student_paid: true, parent_named: true }, null, null],
    [{ student_paid: true, parent_named: false }, "010-1234-5678", null],
    [{ student_paid: false, parent_named: true }, "010-1234-5678", null],
  ])(
    "payer_phone 은 %o, 결제자 휴대폰 %s 에서 %s 다",
    async (flags, phone, expected) => {
      const { payer_phone: _omit, cash_allowed: _flag, ...fromDb } = CONTEXT;
      rpcs.fn_manual_refund_context = () => ({
        data: {
          ...fromDb,
          student_paid: flags.student_paid,
          refund_account_hint: {
            bank: "신한",
            account: "110123456789",
            holder: "김학부모",
            parent_named: flags.parent_named,
          },
        },
        error: null,
      });
      tables = {
        orders: () => ({ data: { user_id: "u-payer" }, error: null }),
        profiles: () => ({ data: { phone }, error: null }),
      };
      setup();

      const r = await get();

      expect(r.status).toBe(200);
      expect(manualRefundContextSchema.parse(r.body).payer_phone).toBe(
        expected,
      );
    },
  );

  // 결제자 휴대폰을 읽지 못하면 비어 있는 값으로 속이지 않고 컨텍스트 전체를 500 으로 돌려준다.
  test.each([
    ["orders", { orders: () => ({ data: null, error: { code: "XX000" } }) }],
    [
      "profiles",
      {
        orders: () => ({ data: { user_id: "u-payer" }, error: null }),
        profiles: () => ({ data: null, error: { code: "XX000" } }),
      },
    ],
  ])(
    "휴대폰을 읽는 %s 조회가 실패하면 500 이고 휴대폰 칸을 비워 내리지 않는다",
    async (_table, failing) => {
      const { payer_phone: _omit, cash_allowed: _flag, ...fromDb } = CONTEXT;
      rpcs.fn_manual_refund_context = () => ({
        data: {
          ...fromDb,
          student_paid: true,
          refund_account_hint: {
            bank: "신한",
            account: "110123456789",
            holder: "김학부모",
            parent_named: true,
          },
        },
        error: null,
      });
      tables = failing;
      setup();

      const r = await get();

      expect(r.status).toBe(500);
      expect(r.body).not.toHaveProperty("payer_phone");
    },
  );

  test("메뉴 권한이 없으면 403 이고 함수를 부르지 않는다", async () => {
    setup(null);
    const r = await get();
    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("보기 권한뿐이면 403 이고 함수를 부르지 않는다(DB 함수가 edit 를 본다)", async () => {
    setup("view");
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

  test("요청일 하루의 첫 순간을 결제한 회원의 시간대로 잘라 환불 계산 함수에 넘긴다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(50000);
    setup();

    const r = await get();

    expect(r.status).toBe(200);
    expect(manualRefundQuoteSchema.parse(r.body)).toEqual({
      calculated: 50000,
      final: 50000,
      clamped_reason: null,
      max_refund: 90000,
      refund_due_date: null,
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

  test("고른 구성(grantIds)을 환불 계산 함수에 넘긴다(REV-01-2#6)", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(28000);
    setup();

    const r = await get({ grantIds: `${GRANT_A},${GRANT_B}` });

    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls.at(-1)?.args).toMatchObject({
      p_grant_ids: [GRANT_A, GRANT_B],
    });
  });

  // 2026-12-04 는 금요일, 2026-12-05 는 토요일이다.
  test.each([
    ["2026-12-01", "2026-12-04"],
    ["2026-12-04", "2026-12-09"],
    ["2026-12-05", "2026-12-09"],
  ])(
    "청약철회 기간 안 요청 %s 의 환급 기한은 3영업일째인 %s 다(REV-01-2#6)",
    async (requestDate, due) => {
      rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
      rpcs.fn_refund_quote = () => ({
        data: [{ refund_amount: 50000, within_withdrawal: true }],
        error: null,
      });
      setup();

      const r = await get({ requestDate });

      expect(manualRefundQuoteSchema.parse(r.body).refund_due_date).toBe(due);
    },
  );

  test("보기 권한뿐이면 403 이고 함수를 부르지 않는다(DB 함수가 edit 를 본다)", async () => {
    setup("view");
    const r = await get();
    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  // fn_manual_refund_context 는 API 가 붙이는 칸(payer_phone)을 돌려주지 않는다.
  test("API 가 붙이는 칸이 없는 DB 컨텍스트로도 금액을 계산한다", async () => {
    const { payer_phone: _omit, ...fromDb } = CONTEXT;
    rpcs.fn_manual_refund_context = () => ({ data: fromDb, error: null });
    rpcs.fn_refund_quote = () => quoteRow(50000);
    setup();

    const r = await get();

    expect(r.status).toBe(200);
    expect(manualRefundQuoteSchema.parse(r.body).final).toBe(50000);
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
      refund_due_date: null,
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

const WINDOW_KEY = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";

const BODY = {
  windowKey: WINDOW_KEY,
  orderId: "ORD-1",
  orderItemIds: [11],
  kind: "general",
  method: "cash",
  amount: 50000,
  adjusted: true,
  reason: "  고객 요청  ",
  requestDate: "2026-12-05",
};

const reservedRow = (overrides: Record<string, unknown> = {}) => ({
  id: 3,
  order_id: "ORD-1",
  amount: 50000,
  status: "cash_pending",
  refund_method: "계좌이체",
  window_key: WINDOW_KEY,
  ...overrides,
});

describe("POST / 현금", () => {
  const post = (body: Record<string, unknown> = {}) =>
    callRoute(route(""), { method: "POST", body: { ...BODY, ...body } });

  test("관리자 토큰으로 예약 함수를 부르고 현금처리중 줄을 manual 출처로 돌려준다", async () => {
    rpcs.fn_manual_refund_reserve = () => ({
      data: reservedRow(),
      error: null,
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(manualRefundRowSchema.parse(r.body)).toMatchObject({
      id: 3,
      source: "manual",
      status: "cash_pending",
      amount: 50000,
    });
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_manual_refund_reserve",
        args: {
          p_order_id: "ORD-1",
          p_window_key: WINDOW_KEY,
          p_amount: 50000,
          p_reason: "고객 요청",
          p_request_date: "2026-12-05",
          p_kind: "general",
          p_method: "계좌이체",
          p_order_item_ids: [11],
          p_adjusted: true,
          p_refund_bank: null,
          p_refund_account: null,
          p_refund_holder: null,
          p_fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      },
    ]);
    expect(kit.toss).not.toHaveBeenCalled();
  });

  test("매출조정이 아닌 건의 금액이 견적과 다르면 409 WC144 이고 예약 함수를 부르지 않는다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(40000);
    setup();

    const r = await post({ adjusted: false, amount: 50000 });

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("WC144");
    expect(userRecorder.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_manual_refund_reserve",
    );
  });

  test("매출조정이 아닌 건은 견적과 같은 금액으로 예약한다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(50000);
    rpcs.fn_manual_refund_reserve = () => ({
      data: reservedRow(),
      error: null,
    });
    setup();

    const r = await post({ adjusted: false, amount: 50000 });

    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls.at(-1)?.name).toBe("fn_manual_refund_reserve");
  });

  test("견적이 최대 환불 금액을 넘어 맞춰진 건은 맞춰진 금액으로 예약한다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(120000);
    rpcs.fn_manual_refund_reserve = () => ({
      data: reservedRow(),
      error: null,
    });
    setup();

    expect((await post({ adjusted: false, amount: 90000 })).status).toBe(200);
  });

  test("같은 창 키와 같은 내용의 이어받기는 견적을 다시 보지 않는다", async () => {
    let fingerprint = "";
    rpcs.fn_manual_refund_reserve = (args) => {
      fingerprint = String(args.p_fingerprint);
      return { data: reservedRow(), error: null };
    };
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(50000);
    setup();
    await post({ adjusted: false });

    tables.manual_refunds = () => ({
      data: { request_fingerprint: fingerprint },
      error: null,
    });
    setup();
    const r = await post({ adjusted: false });

    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_reserve",
    ]);
  });

  test("지문은 내용이 같으면 같고(항목 순서, 사유 앞뒤 공백 무관) 금액이 다르면 다르다", async () => {
    const fingerprints: string[] = [];
    rpcs.fn_manual_refund_reserve = (args) => {
      fingerprints.push(String(args.p_fingerprint));
      return { data: reservedRow(), error: null };
    };
    setup();

    await post({ orderItemIds: [11, 12] });
    await post({ orderItemIds: [12, 11], reason: "고객 요청" });
    await post({ orderItemIds: [11, 12], amount: 49000 });

    expect(fingerprints[0]).toBe(fingerprints[1]);
    expect(fingerprints[0]).not.toBe(fingerprints[2]);
  });

  test("고른 구성은 견적과 예약에 넘기고 지문에도 담는다(REV-01-2#6)", async () => {
    const reserved: Record<string, unknown>[] = [];
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    rpcs.fn_refund_quote = () => quoteRow(50000);
    rpcs.fn_manual_refund_reserve = (args) => {
      reserved.push(args);
      return { data: reservedRow(), error: null };
    };
    setup();

    await post({ adjusted: false, grantIds: [GRANT_A, GRANT_B] });
    expect(
      userRecorder.rpcCalls.find((call) => call.name === "fn_refund_quote")
        ?.args,
    ).toMatchObject({ p_grant_ids: [GRANT_A, GRANT_B] });

    await post({ adjusted: false, grantIds: [GRANT_B, GRANT_A] });
    await post({ adjusted: false, grantIds: [GRANT_A] });

    expect(reserved[0]?.p_grant_ids).toEqual([GRANT_A, GRANT_B]);
    expect(reserved[0]?.p_fingerprint).toBe(reserved[1]?.p_fingerprint);
    expect(reserved[0]?.p_fingerprint).not.toBe(reserved[2]?.p_fingerprint);
  });

  test("환불 계좌는 숫자만 남겨 넘긴다", async () => {
    rpcs.fn_manual_refund_reserve = () => ({
      data: reservedRow(),
      error: null,
    });
    setup();

    await post({
      refundAccount: {
        bank: " 국민 ",
        accountNumber: "123-45-678",
        holder: " 홍길동 ",
      },
    });

    expect(userRecorder.rpcCalls[0]?.args).toMatchObject({
      p_refund_bank: "국민",
      p_refund_account: "12345678",
      p_refund_holder: "홍길동",
    });
  });

  test.each([
    ["WC141", 409, "창을 다시 열어 주세요."],
    ["WC142", 409, "매출취소된 주문입니다. 창을 다시 열어 주세요."],
    [
      "WC143",
      409,
      "이 주문에 처리 중인 환불 신청이 있습니다. 환불 신청 내역에서 처리해 주세요.",
    ],
    [
      "WC163",
      409,
      '이 주문에 처리 중인 수동처리가 있습니다. "처리 중"에서 마무리해 주세요.',
    ],
    ["WC164", 409, "결제가 끝나지 않은 주문입니다. 창을 다시 열어 주세요."],
    [
      "WC144",
      409,
      "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
    ],
    ["WC145", 400, "환불 금액은 1원 이상이어야 합니다."],
    ["WC146", 409, "결제한 회원의 시간대가 없어 수동처리할 수 없습니다."],
    [
      "WC147",
      400,
      "오늘보다 뒤의 날이거나 결제일보다 앞선 날은 요청일로 받을 수 없습니다.",
    ],
    ["WC148", 400, "환불 사유는 1자 이상 200자 이하로 적어 주세요."],
    ["WC149", 400, "환불 종류, 방법, 고른 항목이 맞지 않습니다."],
    ["WC150", 400, "환불할 항목을 하나 이상 골라 주세요."],
    ["WC058", 400, "환불 계좌 정보를 모두 입력해주세요."],
    [
      "WC132",
      409,
      "토스 결제 취소로 돌려줄 수 있는 결제입니다. 토스가 취소할 수 없다고 답한 뒤에만 현금 환급할 수 있습니다.",
    ],
    [
      "WC151",
      400,
      "가상계좌 결제의 카드취소는 환불 계좌의 은행, 계좌번호, 예금주가 모두 필요합니다.",
    ],
    [
      "WC152",
      409,
      "학부모 명의 계좌는 결제사 취소로 처리할 수 없습니다. 현금 환급으로 처리해 주세요.",
    ],
    [
      "WC157",
      409,
      "이용권이 남은 항목이 없어 법정대리인 취소를 할 수 없습니다.",
    ],
    ["WC010", 404, "주문을 찾을 수 없습니다."],
    ["42501", 403, "관리자만 처리할 수 있어요."],
  ])(
    "예약 함수 오류 %s 는 %i 이고 안내 문구를 싣는다",
    async (code, status, message) => {
      rpcs.fn_manual_refund_reserve = () => ({ data: null, error: { code } });
      setup();

      const r = await post();

      expect(r.status).toBe(status);
      expect(problemCode(r.body)).toBe(
        code === "42501"
          ? "FORBIDDEN"
          : code === "WC010"
            ? "ORDER_NOT_FOUND"
            : code,
      );
      expect((r.body as { detail: string }).detail).toBe(message);
    },
  );

  test("보기 권한뿐이면 403 이고 함수를 부르지 않는다", async () => {
    setup("view");
    expect((await post()).status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test.each([
    ["창 키가 uuid 가 아니면", { windowKey: "abc" }],
    ["종류를 모르면", { kind: "other" }],
    ["방법을 모르면", { method: "wire" }],
    ["금액이 정수가 아니면", { amount: 100.5 }],
    ["요청일이 날짜가 아니면", { requestDate: "12/05" }],
  ])("%s 400 이다", async (_name, override) => {
    setup();
    expect((await post(override)).status).toBe(400);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });
});

const TAG = `[mr:${WINDOW_KEY}]`;
const PAYMENT_URL = "https://api.tosspayments.com/v1/payments/pk_1";

const tossReply = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const CANCEL_ENTRY = {
  cancelAmount: 50000,
  cancelReason: `${TAG} 고객 요청`,
  transactionKey: "tx-1",
};

// 결제 조회(GET)와 취소(POST) 응답을 정한다. 호출은 kit.toss 에 쌓인다.
function toss(replies: { lookup?: () => unknown; cancel?: () => unknown }) {
  kit.toss.mockImplementation((_url: string, init?: { method?: string }) => {
    const isCancel = init?.method === "POST";
    const reply = isCancel ? replies.cancel?.() : replies.lookup?.();
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve(reply);
  });
}

const cancelCalls = () =>
  kit.toss.mock.calls.filter(
    ([, init]: unknown[]) =>
      (init as { method?: string } | undefined)?.method === "POST",
  );

describe("POST / 카드", () => {
  const post = (body: Record<string, unknown> = {}) =>
    callRoute(route(""), {
      method: "POST",
      body: { ...BODY, method: "card", ...body },
    });

  beforeEach(() => {
    tables.orders = () => ({
      data: { payment_key: "pk_1", raw: {} },
      error: null,
    });
    rpcs.fn_manual_refund_reserve = () => ({
      data: reservedRow({ status: "processing", refund_method: "카드취소" }),
      error: null,
    });
    rpcs.fn_manual_refund_finalize = () => ({
      data: reservedRow({ status: "completed", refund_method: "카드취소" }),
      error: null,
    });
  });

  test("토스 취소가 성공하면 확정 함수를 부르고 완료된 줄을 돌려준다", async () => {
    toss({
      lookup: () =>
        tossReply(200, { status: "DONE", balanceAmount: 90000, cancels: null }),
      cancel: () => tossReply(200, { cancels: [CANCEL_ENTRY] }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      id: 3,
      source: "manual",
      status: "completed",
    });
    expect(cancelCalls()).toHaveLength(1);
    const [url, init] = cancelCalls()[0] as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(url).toBe(`${PAYMENT_URL}/cancel`);
    expect(init.headers["Idempotency-Key"]).toBe(`manual-refund-${WINDOW_KEY}`);
    expect(JSON.parse(init.body)).toEqual({
      cancelReason: `${TAG} 고객 요청`,
      cancelAmount: 50000,
    });
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_reserve",
      "fn_manual_refund_record_reply",
      "fn_manual_refund_record_reply",
      "fn_manual_refund_finalize",
    ]);
    expect(userRecorder.rpcCalls[1]?.args).toEqual({
      p_window_key: WINDOW_KEY,
      p_reply: { status: null, sent_at: expect.any(String) },
    });
    expect(userRecorder.rpcCalls[2]?.args).toEqual({
      p_window_key: WINDOW_KEY,
      p_reply: { status: 200 },
    });
    expect(userRecorder.rpcCalls.at(-1)).toEqual({
      name: "fn_manual_refund_finalize",
      args: { p_window_key: WINDOW_KEY, p_toss_cancel: CANCEL_ENTRY },
    });
  });

  test("토스가 분명히 거절하면 줄을 실패로 닫고 토스 메시지를 4xx 로 돌려준다(확정하지 않는다)", async () => {
    rpcs.fn_manual_refund_fail = () => ({
      data: reservedRow({ status: "failed" }),
      error: null,
    });
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
      cancel: () =>
        tossReply(403, {
          code: "EXCEED_MAX_REFUND_DUE",
          message: "환불 가능한 기간이 지났습니다.",
        }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("TOSS_CANCEL_FAILED");
    expect(JSON.stringify(r.body)).toContain("환불 가능한 기간이 지났습니다.");
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_reserve",
      "fn_manual_refund_record_reply",
      "fn_manual_refund_record_reply",
      "fn_manual_refund_fail",
    ]);
    expect(userRecorder.rpcCalls[1]?.args).toEqual({
      p_window_key: WINDOW_KEY,
      p_reply: { status: null, sent_at: expect.any(String) },
    });
    expect(userRecorder.rpcCalls[2]?.args).toEqual({
      p_window_key: WINDOW_KEY,
      p_reply: {
        status: 403,
        code: "EXCEED_MAX_REFUND_DUE",
        message: "환불 가능한 기간이 지났습니다.",
      },
    });
    expect(userRecorder.rpcCalls.at(-1)?.args).toEqual({
      p_window_key: WINDOW_KEY,
    });
  });

  test.each([
    [
      "5xx",
      () => tossReply(500, { code: "FAILED_INTERNAL_SYSTEM_PROCESSING" }),
    ],
    ["429", () => tossReply(429, { code: "TOO_MANY_REQUESTS" })],
    ["네트워크 오류", () => new Error("socket hang up")],
  ])(
    "토스 취소 결과를 알 수 없으면(%s) 줄을 처리 중으로 두고 502 로 다시 보내라고 한다",
    async (_name, cancel) => {
      toss({
        lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
        cancel,
      });
      setup();

      const r = await post();

      expect(r.status).toBe(502);
      expect(problemCode(r.body)).toBe("MANUAL_REFUND_TOSS_OUTCOME_UNKNOWN");
      expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual(
        _name === "네트워크 오류"
          ? ["fn_manual_refund_reserve", "fn_manual_refund_record_reply"]
          : [
              "fn_manual_refund_reserve",
              "fn_manual_refund_record_reply",
              "fn_manual_refund_record_reply",
            ],
      );
      // 보냄 표시는 어떤 결과든 남는다. 네트워크 오류면 표시가 마지막 기록이라 결과 불명으로 읽힌다.
      expect(userRecorder.rpcCalls[1]?.args).toEqual({
        p_window_key: WINDOW_KEY,
        p_reply: { status: null, sent_at: expect.any(String) },
      });
    },
  );

  test("토스 취소를 보내기 전에 보냄 표시를 먼저 남긴다", async () => {
    const callsAtCancel: string[][] = [];
    toss({
      lookup: () =>
        tossReply(200, { status: "DONE", balanceAmount: 90000, cancels: null }),
      cancel: () => {
        callsAtCancel.push(userRecorder.rpcCalls.map((call) => call.name));
        return tossReply(200, { cancels: [CANCEL_ENTRY] });
      },
    });
    setup();

    await post();

    expect(callsAtCancel).toEqual([
      ["fn_manual_refund_reserve", "fn_manual_refund_record_reply"],
    ]);
  });

  test("보냄 표시를 남기지 못하면 토스에 취소를 보내지 않고 오류를 돌려준다", async () => {
    rpcs.fn_manual_refund_record_reply = () => ({
      data: null,
      error: { code: "XX000" },
    });
    toss({
      lookup: () =>
        tossReply(200, { status: "DONE", balanceAmount: 90000, cancels: null }),
      cancel: () => tossReply(200, { cancels: [CANCEL_ENTRY] }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(500);
    expect(cancelCalls()).toHaveLength(0);
    expect(userRecorder.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_manual_refund_finalize",
    );
  });

  test("끊겼던 요청을 같은 창 키로 다시 보내면 토스에 이미 있는 취소로 확정하고 취소를 다시 보내지 않는다", async () => {
    toss({
      lookup: () =>
        tossReply(200, {
          status: "PARTIAL_CANCELED",
          balanceAmount: 40000,
          cancels: [CANCEL_ENTRY],
        }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "completed" });
    expect(cancelCalls()).toHaveLength(0);
    expect(userRecorder.rpcCalls.at(-1)).toEqual({
      name: "fn_manual_refund_finalize",
      args: { p_window_key: WINDOW_KEY, p_toss_cancel: CANCEL_ENTRY },
    });
  });

  test("이 창의 취소가 없고 금액이 결제사 잔액보다 크면 줄을 실패로 닫고 토스에 취소를 보내지 않는다", async () => {
    rpcs.fn_manual_refund_fail = () => ({
      data: reservedRow({ status: "failed" }),
      error: null,
    });
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 30000 }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("MANUAL_REFUND_TOSS_BALANCE_EXCEEDED");
    expect(JSON.stringify(r.body)).toContain("30,000원");
    expect(cancelCalls()).toHaveLength(0);
    expect(userRecorder.rpcCalls.at(-1)?.name).toBe("fn_manual_refund_fail");
  });

  test("가상계좌 결제는 본문의 환불 계좌를 토스 환불 수취 계좌로 보낸다", async () => {
    tables.orders = () => ({
      data: {
        payment_key: "pk_1",
        raw: { virtualAccount: { accountNumber: "1" } },
      },
      error: null,
    });
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
      cancel: () => tossReply(200, { cancels: [CANCEL_ENTRY] }),
    });
    setup();

    await post({
      refundAccount: {
        bank: "088",
        accountNumber: "110-123-456",
        holder: "홍길동",
      },
    });

    const [, init] = cancelCalls()[0] as [string, { body: string }];
    expect(JSON.parse(init.body).refundReceiveAccount).toEqual({
      bank: "088",
      accountNumber: "110123456",
      holderName: "홍길동",
    });
  });

  test.each([
    "IDEMPOTENT_REQUEST_PROCESSING",
    "ALREADY_REFUNDING_PAYMENT",
    "PROVIDER_ERROR",
    "ALREADY_PROCESSING_REQUEST",
  ])(
    "토스가 %s 로 4xx 를 돌려주면 처리 중으로 보고 줄을 닫지 않고 502 로 알린다",
    async (tossCode) => {
      toss({
        lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
        cancel: () => tossReply(409, { code: tossCode, message: "처리 중" }),
      });
      setup();

      const r = await post();

      expect(r.status).toBe(502);
      expect(problemCode(r.body)).toBe("MANUAL_REFUND_TOSS_OUTCOME_UNKNOWN");
      expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
        "fn_manual_refund_reserve",
        "fn_manual_refund_record_reply",
        "fn_manual_refund_record_reply",
      ]);
      expect(userRecorder.rpcCalls[2]?.args).toEqual({
        p_window_key: WINDOW_KEY,
        p_reply: { status: 409, code: tossCode, message: "처리 중" },
      });
    },
  );

  test("결제 조회가 실패하면 줄을 처리 중으로 두고 취소를 보내지 않는다", async () => {
    toss({ lookup: () => tossReply(500, { message: "토스 오류" }) });
    setup();

    const r = await post();

    expect(r.status).toBe(502);
    expect(problemCode(r.body)).toBe("MANUAL_REFUND_TOSS_OUTCOME_UNKNOWN");
    expect(cancelCalls()).toHaveLength(0);
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_reserve",
    ]);
  });

  test("결제 승인 키가 없으면 토스를 부르지 않고 줄을 실패로 닫는다", async () => {
    tables.orders = () => ({
      data: { payment_key: null, raw: {} },
      error: null,
    });
    rpcs.fn_manual_refund_fail = () => ({
      data: reservedRow({ status: "failed" }),
      error: null,
    });
    setup();

    const r = await post();

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("PAYMENT_KEY_MISSING");
    expect(kit.toss).not.toHaveBeenCalled();
    expect(userRecorder.rpcCalls.at(-1)?.name).toBe("fn_manual_refund_fail");
  });

  test("토스 취소 뒤 확정 함수가 실패해도 줄은 처리 중으로 남고 안내를 돌려준다", async () => {
    rpcs.fn_manual_refund_finalize = () => ({
      data: null,
      error: { code: "XX000" },
    });
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
      cancel: () => tossReply(200, { cancels: [CANCEL_ENTRY] }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(500);
    expect(userRecorder.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_manual_refund_fail",
    );
  });

  test("같은 창 키가 이미 실패로 닫혔으면 창을 다시 열라고 한다", async () => {
    rpcs.fn_manual_refund_reserve = () => ({
      data: reservedRow({ status: "failed" }),
      error: null,
    });
    setup();

    const r = await post();

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("WC141");
    expect(kit.toss).not.toHaveBeenCalled();
  });

  test("이미 완료된 같은 창의 재시도는 토스를 부르지 않고 그 줄을 돌려준다", async () => {
    rpcs.fn_manual_refund_reserve = () => ({
      data: reservedRow({ status: "completed" }),
      error: null,
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "completed" });
    expect(kit.toss).not.toHaveBeenCalled();
  });
});

describe("POST /:id/cash-complete", () => {
  const post = (body: unknown, id = "3") =>
    callRoute(route("/:id/cash-complete"), {
      method: "POST",
      query: { id },
      body,
    });

  test("송금 증빙을 다듬어 현금 완료 함수에 넘기고 완료된 줄을 manual 출처로 돌려준다", async () => {
    rpcs.fn_manual_refund_complete_cash = () => ({
      data: reservedRow({ status: "completed" }),
      error: null,
    });
    setup();

    const r = await post({ transferProof: "  국민 123-45 송금 완료  " });

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      id: 3,
      source: "manual",
      status: "completed",
    });
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_manual_refund_complete_cash",
        args: {
          p_manual_refund_id: 3,
          p_transfer_proof: "국민 123-45 송금 완료",
        },
      },
    ]);
  });

  test("송금 증빙이 비면 400 이고 함수를 부르지 않는다", async () => {
    setup();
    const r = await post({ transferProof: "   " });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain(
      "송금증 또는 송금 내역을 입력해주세요.",
    );
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test.each([
    ["WC153", 404],
    ["WC154", 409],
    ["WC130", 400],
  ])("함수 오류 %s 는 %i 다", async (code, status) => {
    rpcs.fn_manual_refund_complete_cash = () => ({
      data: null,
      error: { code },
    });
    setup();
    const r = await post({ transferProof: "송금 완료" });
    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(code);
  });

  test("보기 권한뿐이면 403 이다", async () => {
    setup("view");
    expect((await post({ transferProof: "송금 완료" })).status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });
});

const STORED = {
  status: "processing",
  refund_method: "카드취소",
  refund_kind: "general",
  request_date: "2026-12-08",
  reason: "고객 요청",
  refund_bank: null,
  refund_account: null,
  refund_holder: null,
};

describe("GET /:windowKey", () => {
  const get = (windowKey = WINDOW_KEY) =>
    callRoute(route("/:windowKey"), { query: { windowKey } });

  beforeEach(() => {
    rpcs.fn_manual_refund_resume = () => ({
      data: reservedRow(STORED),
      error: null,
    });
  });

  test("저장된 처리 중 줄의 금액, 종류, 방법, 사유, 요청일을 읽기 함수로 돌려준다", async () => {
    setup();

    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      amount: 50000,
      refund_kind: "general",
      refund_method: "카드취소",
      reason: "고객 요청",
      request_date: "2026-12-08",
    });
    expect(userRecorder.rpcCalls).toEqual([
      { name: "fn_manual_refund_resume", args: { p_window_key: WINDOW_KEY } },
    ]);
    expect(kit.toss).not.toHaveBeenCalled();
  });

  test("저장된 환불 계좌번호는 끝 4자리만 남기고 가려서 돌려준다", async () => {
    rpcs.fn_manual_refund_resume = () => ({
      data: reservedRow({
        ...STORED,
        refund_bank: "국민",
        refund_account: "123456789012",
        refund_holder: "김학부모",
      }),
      error: null,
    });
    setup();

    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      refund_bank: "국민",
      refund_account: "****9012",
      refund_holder: "김학부모",
    });
    expect(JSON.stringify(r.body)).not.toContain("123456789012");
  });

  test("계좌번호가 4자리 이하면 전부 가린다", async () => {
    rpcs.fn_manual_refund_resume = () => ({
      data: reservedRow({ ...STORED, refund_account: "123" }),
      error: null,
    });
    setup();
    expect((await get()).body).toMatchObject({ refund_account: "****" });
  });

  test.each([
    ["WC153", 404],
    ["WC154", 409],
  ])("함수 오류 %s 는 %i 이다", async (code, status) => {
    rpcs.fn_manual_refund_resume = () => ({ data: null, error: { code } });
    setup();
    const r = await get();
    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(code);
  });

  test("보기 권한뿐이면 403 이다", async () => {
    setup("view");
    expect((await get()).status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("창 키가 uuid 가 아니면 400 이다", async () => {
    setup();
    expect((await get("abc")).status).toBe(400);
  });
});

describe("POST /:windowKey/resume", () => {
  const post = (windowKey = WINDOW_KEY) =>
    callRoute(route("/:windowKey/resume"), {
      method: "POST",
      query: { windowKey },
    });

  beforeEach(() => {
    tables.orders = () => ({
      data: { payment_key: "pk_1", raw: {} },
      error: null,
    });
    rpcs.fn_manual_refund_resume = () => ({
      data: reservedRow(STORED),
      error: null,
    });
    rpcs.fn_manual_refund_finalize = () => ({
      data: reservedRow({ ...STORED, status: "completed" }),
      error: null,
    });
  });

  test("저장된 줄의 금액과 사유로 같은 창 키를 달아 토스에 다시 요청하고 확정한다", async () => {
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
      cancel: () => tossReply(200, { cancels: [CANCEL_ENTRY] }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      id: 3,
      source: "manual",
      status: "completed",
    });
    const [, init] = cancelCalls()[0] as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(init.headers["Idempotency-Key"]).toBe(`manual-refund-${WINDOW_KEY}`);
    expect(JSON.parse(init.body)).toEqual({
      cancelReason: `${TAG} 고객 요청`,
      cancelAmount: 50000,
    });
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_resume",
      "fn_manual_refund_record_reply",
      "fn_manual_refund_record_reply",
      "fn_manual_refund_finalize",
    ]);
    expect(userRecorder.rpcCalls[0]?.args).toEqual({
      p_window_key: WINDOW_KEY,
    });
  });

  test("저장된 환불 계좌번호는 가리지 않고 토스에 그대로 보낸다", async () => {
    rpcs.fn_manual_refund_resume = () => ({
      data: reservedRow({
        ...STORED,
        refund_bank: "국민",
        refund_account: "123456789012",
        refund_holder: "김학부모",
      }),
      error: null,
    });
    tables.orders = () => ({
      data: { payment_key: "pk_1", raw: { virtualAccount: { bank: "국민" } } },
      error: null,
    });
    toss({
      lookup: () =>
        tossReply(200, { status: "DONE", balanceAmount: 90000, cancels: null }),
      cancel: () => tossReply(200, { cancels: [CANCEL_ENTRY] }),
    });
    setup();

    await post();

    const [, init] = cancelCalls()[0] as [string, { body: string }];
    expect(JSON.parse(init.body).refundReceiveAccount).toMatchObject({
      accountNumber: "123456789012",
    });
  });

  test("토스에 이 창의 취소가 이미 있으면 다시 보내지 않고 그 취소로 확정한다", async () => {
    toss({
      lookup: () =>
        tossReply(200, {
          status: "PARTIAL_CANCELED",
          balanceAmount: 40000,
          cancels: [CANCEL_ENTRY],
        }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(cancelCalls()).toHaveLength(0);
    expect(userRecorder.rpcCalls.at(-1)).toEqual({
      name: "fn_manual_refund_finalize",
      args: { p_window_key: WINDOW_KEY, p_toss_cancel: CANCEL_ENTRY },
    });
  });

  test("결과를 알 수 없으면 줄을 닫지 않고 502 로 알린다", async () => {
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
      cancel: () =>
        tossReply(500, { code: "FAILED_INTERNAL_SYSTEM_PROCESSING" }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(502);
    expect(problemCode(r.body)).toBe("MANUAL_REFUND_TOSS_OUTCOME_UNKNOWN");
    expect(userRecorder.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_manual_refund_fail",
    );
  });

  test.each([
    ["WC153", 404],
    ["WC154", 409],
  ])("함수 오류 %s 는 %i 이고 토스를 부르지 않는다", async (code, status) => {
    rpcs.fn_manual_refund_resume = () => ({ data: null, error: { code } });
    setup();
    const r = await post();
    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(code);
    expect(kit.toss).not.toHaveBeenCalled();
  });

  test("보기 권한뿐이면 403 이고 함수를 부르지 않는다", async () => {
    setup("view");
    expect((await post()).status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("창 키가 uuid 가 아니면 400 이다", async () => {
    setup();
    expect((await post("abc")).status).toBe(400);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });
});

describe("POST /:windowKey/fail-after-lookup", () => {
  const post = (windowKey = WINDOW_KEY) =>
    callRoute(route("/:windowKey/fail-after-lookup"), {
      method: "POST",
      query: { windowKey },
    });

  beforeEach(() => {
    tables.orders = () => ({
      data: { payment_key: "pk_1", raw: {} },
      error: null,
    });
    rpcs.fn_manual_refund_resume = () => ({
      data: reservedRow(STORED),
      error: null,
    });
    rpcs.fn_manual_refund_fail_after_lookup = () => ({
      data: reservedRow({ ...STORED, status: "failed" }),
      error: null,
    });
    rpcs.fn_manual_refund_finalize = () => ({
      data: reservedRow({ ...STORED, status: "completed" }),
      error: null,
    });
  });

  test("토스에 이 창의 취소가 없으면 조회 뒤 실패로 닫는다", async () => {
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: 3, source: "manual", status: "failed" });
    expect(cancelCalls()).toHaveLength(0);
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_resume",
      "fn_manual_refund_fail_after_lookup",
    ]);
    expect(userRecorder.rpcCalls.at(-1)?.args).toEqual({
      p_window_key: WINDOW_KEY,
    });
  });

  test("토스에 이 창의 취소가 있으면 실패로 닫지 않고 처리완료로 확정한다", async () => {
    toss({
      lookup: () =>
        tossReply(200, {
          status: "PARTIAL_CANCELED",
          balanceAmount: 40000,
          cancels: [CANCEL_ENTRY],
        }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "completed" });
    expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
      "fn_manual_refund_resume",
      "fn_manual_refund_finalize",
    ]);
    expect(userRecorder.rpcCalls.at(-1)?.args).toEqual({
      p_window_key: WINDOW_KEY,
      p_toss_cancel: CANCEL_ENTRY,
    });
  });

  test.each([
    ["401", () => tossReply(401, { code: "UNAUTHORIZED_KEY" })],
    ["403", () => tossReply(403, { code: "API_KEY_ACCESS_DENIED" })],
    ["404", () => tossReply(404, { code: "NOT_FOUND_PAYMENT" })],
    ["네트워크 오류", () => new Error("socket hang up")],
  ])(
    "결제사 조회가 안 되면(%s) 닫지 않고 502 와 안내 문구를 돌려준다",
    async (_name, lookup) => {
      toss({ lookup });
      setup();

      const r = await post();

      expect(r.status).toBe(502);
      expect(problemCode(r.body)).toBe("MANUAL_REFUND_TOSS_LOOKUP_FAILED");
      expect((r.body as { detail: string }).detail).toBe(
        "결제사 확인이 되지 않아 닫을 수 없습니다. 개발팀에 알려 주세요.",
      );
      expect(userRecorder.rpcCalls.map((call) => call.name)).toEqual([
        "fn_manual_refund_resume",
      ]);
    },
  );

  test("마지막 결제사 답이 처리 중 계열이면 409 WC158 과 안내 문구다", async () => {
    rpcs.fn_manual_refund_fail_after_lookup = () => ({
      data: null,
      error: { code: "WC158" },
    });
    toss({
      lookup: () => tossReply(200, { status: "DONE", balanceAmount: 90000 }),
    });
    setup();

    const r = await post();

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("WC158");
    expect((r.body as { detail: string }).detail).toBe(
      "결제사가 아직 처리 중입니다. 잠시 뒤 다시 확인해 주세요.",
    );
  });

  test.each([
    ["WC153", 404],
    ["WC154", 409],
  ])(
    "줄을 읽는 함수 오류 %s 는 %i 이고 토스를 부르지 않는다",
    async (code, status) => {
      rpcs.fn_manual_refund_resume = () => ({ data: null, error: { code } });
      setup();
      const r = await post();
      expect(r.status).toBe(status);
      expect(kit.toss).not.toHaveBeenCalled();
    },
  );

  test("보기 권한뿐이면 403 이다", async () => {
    setup("view");
    expect((await post()).status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("창 키가 uuid 가 아니면 400 이다", async () => {
    setup();
    expect((await post("abc")).status).toBe(400);
  });
});
