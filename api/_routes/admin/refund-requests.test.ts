// /api/admin/refund-requests 계약 검증. 상태 전이와 현금 환급은 관리자 본인 토큰으로 RPC 를 부르고, WC 오류는 정해진 problem 코드로 바꾼다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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

const toss = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

vi.mock("#api/_lib/tossFetch.js", () => ({ tossFetch: toss.fetch }));

// setup 파일이 감사 적재를 막아 두므로, 마스킹 해제 기록을 보는 이 파일은 실제 모듈을 쓴다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  user: null as unknown,
  tokens: [] as string[],
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => {
    kit.tokens.push(token);
    return kit.user;
  },
}));

import {
  lateCompensationSentSchema,
  refundBadgeSchema,
  refundCashExportSchema,
  refundCashPendingListSchema,
  refundCountsSchema,
  refundDetailSchema,
  refundLedgerCorrectionSchema,
  refundRowSchema,
} from "@winning/shared/refund/contract.js";
import { app } from "#api/_routes/app.js";

// 감사 행을 실제로 적재하게 한다(vitest.setup.ts 는 기본으로 끈다).
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const route = (path: string) => ({
  app,
  path: `/api/admin/refund-requests${path}`,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let userRecorder: ReturnType<typeof createRecorder>;

let adminRpcs: Record<string, (args: Record<string, unknown>) => Result> = {};

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "refundRequests", level }] : [],
    tables,
    rpcs: adminRpcs,
  });
  userRecorder = createRecorder({}, rpcs);
  kit.user = { rpc: userRecorder.rpc };
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const ok =
  (data: unknown): Respond =>
  () => ({ data, error: null });

const ROW = { id: 7, status: "reviewing", reject_reason: null };

beforeEach(() => {
  kit.tokens = [];
  tables = {};
  rpcs = {};
  toss.fetch.mockReset();
  adminRpcs = {
    fn_refund_max_amount: () => ({ data: 8000, error: null }),
  };
});

describe("POST /:id/transition", () => {
  const post = (body: unknown, id = "7") =>
    callRoute(route("/:id/transition"), {
      method: "POST",
      query: { id },
      body,
    });

  test("검토 시작은 관리자 토큰으로 전이 함수를 부르고 바뀐 행을 돌려준다", async () => {
    rpcs.fn_admin_transition_refund = () => ({ data: ROW, error: null });
    setup();

    const r = await post({ action: "start_review" });

    expect(r.status).toBe(200);
    expect(refundRowSchema.parse(r.body)).toMatchObject({
      id: 7,
      status: "reviewing",
    });
    expect(kit.tokens).toEqual(["admin-token"]);
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_admin_transition_refund",
        args: { p_refund_request_id: 7, p_action: "start_review" },
      },
    ]);
  });

  test("반려 사유를 그대로 넘긴다(빈 사유는 함수가 '사유 미입력'으로 저장한다)", async () => {
    rpcs.fn_admin_transition_refund = () => ({
      data: {
        ...ROW,
        status: "rejected",
        reject_reason: "환불 규정에 부합하지 않음",
      },
      error: null,
    });
    setup();

    const r = await post({
      action: "reject",
      reason: "환불 규정에 부합하지 않음",
    });

    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls[0]?.args).toEqual({
      p_refund_request_id: 7,
      p_action: "reject",
      p_reason: "환불 규정에 부합하지 않음",
    });
  });

  test("모르는 동작은 400 이고 함수를 부르지 않는다", async () => {
    setup();
    const r = await post({ action: "complete" });
    expect(r.status).toBe(400);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("보기 권한뿐이면 403 이다", async () => {
    setup("view");
    const r = await post({ action: "approve" });
    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test.each([
    ["WC036", 409, "WC036"],
    ["WC035", 409, "WC035"],
    ["WC026", 404, "REFUND_NOT_FOUND"],
  ])("함수 오류 %s 는 %i %s 다", async (code, status, problem) => {
    rpcs.fn_admin_transition_refund = () => ({ data: null, error: { code } });
    setup();

    const r = await post({ action: "approve" });

    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(problem);
  });

  test("모르는 DB 오류는 500 이다", async () => {
    rpcs.fn_admin_transition_refund = () => ({
      data: null,
      error: { code: "XX000" },
    });
    setup();
    const r = await post({ action: "approve" });
    expect(r.status).toBe(500);
  });
});

describe("현금 환급", () => {
  const account = { bank: "88", account: "110123456789", holder: "결제자" };
  const cashArgs = {
    p_refund_request_id: 7,
    p_refund_bank: "88",
    p_refund_account: "110123456789",
    p_refund_holder: "결제자",
  };

  // 현금 환급은 받는 계좌를 꼭 받는다(REV-01-2#7).
  test("계좌가 없으면 400 이고 아무 함수도 부르지 않는다", async () => {
    setup();
    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: {},
    });
    expect(r.status).toBe(400);
    expect(userRecorder.rpcCalls).toEqual([]);
  });

  test("POST /:id/cash 는 현금 환급 등록 함수를 부른다", async () => {
    rpcs.fn_start_cash_refund = () => ({
      data: { id: 7, status: "cash_pending" },
      error: null,
    });
    setup();

    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: { account },
    });

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: 7, status: "cash_pending" });
    expect(userRecorder.rpcCalls).toEqual([
      { name: "fn_start_cash_refund", args: cashArgs },
    ]);
  });

  test.each([
    ["WC037", 409],
    ["WC039", 409],
    ["WC036", 409],
    ["WC132", 409],
    ["WC135", 409],
  ])("등록 함수 오류 %s 는 %i 다", async (code, status) => {
    rpcs.fn_start_cash_refund = () => ({ data: null, error: { code } });
    setup();
    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: { account },
    });
    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(code);
  });

  test("카드 취소 결과를 모르는 신청의 현금 환급(WC167)은 카드 환불을 다시 누르라고 알린다", async () => {
    rpcs.fn_start_cash_refund = () => ({
      data: null,
      error: { code: "WC167" },
    });
    setup();
    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: { account },
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      code: "WC167",
      detail:
        "카드 환불 결과를 확인하지 못했어요. 카드 환불을 다시 눌러 확인해 주세요.",
    });
  });

  test("처리할 수 없는 상태의 현금 환급 등록은 이미 처리된 신청이라고 알린다", async () => {
    rpcs.fn_start_cash_refund = () => ({
      data: null,
      error: { code: "WC036" },
    });
    setup();
    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: { account },
    });
    expect(r.body).toMatchObject({
      detail: "이미 처리된 신청입니다. 창을 다시 열어 주세요.",
    });
  });

  // 창에서 고친 금액과 사유를 먼저 남기고 현금 환급으로 넘긴다(REV-01-2#5). 현금 환급은 결제사에 보내는 금액이 아니다.
  test("금액을 보내면 금액 함수를 부른 뒤 현금 환급으로 넘긴다", async () => {
    rpcs.fn_set_refund_amount = () => ({ data: { id: 7 }, error: null });
    rpcs.fn_start_cash_refund = () => ({
      data: { id: 7, status: "cash_pending" },
      error: null,
    });
    setup();

    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: { amount: 4000, adjustReason: " 일부 이용 ", account },
    });

    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_set_refund_amount",
        args: {
          p_refund_request_id: 7,
          p_amount: 4000,
          p_reason: "일부 이용",
          p_card: false,
        },
      },
      { name: "fn_start_cash_refund", args: cashArgs },
    ]);
  });

  test("금액 함수가 거절하면 현금 환급으로 넘기지 않는다", async () => {
    rpcs.fn_set_refund_amount = () => ({
      data: null,
      error: { code: "WC144" },
    });
    setup();

    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: { amount: 9000, adjustReason: "x", account },
    });

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      code: "WC144",
      detail:
        "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
    });
    expect(userRecorder.rpcCalls).toHaveLength(1);
  });

  test("완료는 송금 증빙을 다듬어 넘긴다", async () => {
    rpcs.fn_complete_cash_refund = () => ({
      data: { id: 7, status: "completed" },
      error: null,
    });
    setup();

    const r = await callRoute(route("/:id/cash-complete"), {
      method: "POST",
      query: { id: "7" },
      body: { transferProof: "  국민 123-45 송금 완료  " },
    });

    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_complete_cash_refund",
        args: {
          p_refund_request_id: 7,
          p_transfer_proof: "국민 123-45 송금 완료",
        },
      },
    ]);
  });

  test("송금 증빙이 비면 400 이고 안내 문구를 싣는다", async () => {
    setup();

    const r = await callRoute(route("/:id/cash-complete"), {
      method: "POST",
      query: { id: "7" },
      body: { transferProof: "   " },
    });

    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain(
      "송금증 또는 송금 내역을 입력해주세요.",
    );
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("이미 완료된 건을 다시 완료하면 409 WC036 이다(두 번 완료 방지)", async () => {
    rpcs.fn_complete_cash_refund = () => ({
      data: null,
      error: { code: "WC036" },
    });
    setup();

    const r = await callRoute(route("/:id/cash-complete"), {
      method: "POST",
      query: { id: "7" },
      body: { transferProof: "송금 완료" },
    });

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("WC036");
  });
});

const DETAIL = {
  id: 7,
  order_id: "o1",
  order_name: "[이용권] 학습진단",
  amount: 8000,
  reason: "단순 변심",
  status: "approved",
  approval_status: "approved",
  reject_reason: null,
  created_at: "2026-12-01T00:00:00Z",
  user_id: "u-payer",
  student_profile_id: "u-student",
  account_parent_named: false,
  admin_memo: null,
};

const DETAIL_ORDER = {
  list_amount: 10000,
  discount_amount: 2000,
  amount: 8000,
  paid_at: "2026-11-30T00:00:00Z",
};

describe("읽기", () => {
  test("GET /:id 는 신청, 이름, 주문 금액을 돌려준다", async () => {
    tables = {
      refund_requests: ok({
        id: 7,
        order_id: "o1",
        order_name: "[이용권] 학습진단",
        amount: 8000,
        reason: "단순 변심",
        status: "approved",
        approval_status: "approved",
        reject_reason: null,
        created_at: "2026-12-01T00:00:00Z",
        user_id: "u-payer",
        student_profile_id: "u-student",
        account_parent_named: true,
        admin_memo: null,
      }),
      orders: ok({
        user_id: "u-payer",
        list_amount: 10000,
        discount_amount: 2000,
        amount: 8000,
        paid_at: "2026-11-30T00:00:00Z",
      }),
      profiles: (query) =>
        ok(
          argsOf(query, "in") === undefined
            ? null
            : [
                { id: "u-payer", name: "QA학부모" },
                { id: "u-student", name: "QA학생" },
              ],
        )(query),
    };
    setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(r.status).toBe(200);
    expect(refundDetailSchema.parse(r.body)).toMatchObject({
      id: 7,
      payer_name: "QA학부모",
      student_name: "QA학생",
      account_parent_named: true,
      admin_memo: null,
      order: { list_amount: 10000, discount_amount: 2000, amount: 8000 },
    });
  });

  // REV-02-1#1.2: 신청자(이름과 학생 또는 학부모)와 결제한 사람(이름)을 따로 싣는다.
  test.each([
    ["u-parent", "parent", "QA학부모"],
    ["u-student", "student", "QA학생"],
  ])(
    "GET /:id 는 신청자 %s 를 %s 로, 주문을 결제한 사람을 따로 싣는다(REV-02-1#1.2)",
    async (requestedBy, role) => {
      tables = {
        refund_requests: ok({
          ...DETAIL,
          user_id: requestedBy,
          requested_by: requestedBy,
          student_profile_id: "u-student",
          parent_profile_id: "u-parent",
        }),
        orders: ok({ ...DETAIL_ORDER, user_id: "u-payer" }),
        profiles: ok([
          { id: "u-parent", name: "QA학부모" },
          { id: "u-student", name: "QA학생" },
          { id: "u-payer", name: "QA결제자" },
        ]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(r.status).toBe(200);
      expect(refundDetailSchema.parse(r.body)).toMatchObject({
        requester_name: requestedBy === "u-parent" ? "QA학부모" : "QA학생",
        requester_role: role,
        payer_name: "QA결제자",
      });
    },
  );

  // 2026-12-03T15:30:00Z 는 서울에서 12월 4일(금) 00:30 이다.
  test.each([
    [true, "Asia/Seoul", "2026-12-09"],
    [true, "UTC", "2026-12-08"],
    [false, "Asia/Seoul", null],
  ])(
    "GET /:id 의 환급 기한은 청약철회 %s, 결제자 시간대 %s 면 %s 다(REV-01-2#6)",
    async (within, zone, due) => {
      tables = {
        refund_requests: ok({
          ...DETAIL,
          created_at: "2026-12-03T15:30:00Z",
          within_withdrawal: within,
        }),
        orders: ok(DETAIL_ORDER),
        profiles: ok([{ id: "u-payer", name: "QA학부모", time_zone: zone }]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(refundDetailSchema.parse(r.body).refund_due_date).toBe(due);
    },
  );

  // 반려해도 환급 기한은 멈추지 않는다(REV-02#1.13). 기한은 신청한 날에서만 센다.
  test("GET /:id 의 환급 기한은 반려한 신청도 같다(REV-02#1.13)", async () => {
    tables = {
      refund_requests: ok({
        ...DETAIL,
        status: "rejected",
        reject_reason: "계좌 확인이 안 되었어요.",
        created_at: "2026-12-03T15:30:00Z",
        within_withdrawal: true,
      }),
      orders: ok(DETAIL_ORDER),
      profiles: ok([
        { id: "u-payer", name: "QA학부모", time_zone: "Asia/Seoul" },
      ]),
    };
    setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(refundDetailSchema.parse(r.body).refund_due_date).toBe("2026-12-09");
  });

  // 창을 다시 열면 "환불 금액" 줄은 약관 기준 금액이고, 조정한 금액과 사유는 따로 온다(REV-01-2#5, #6).
  test.each([
    [
      { amount: 4000, quoted_amount: 8000, adjust_reason: "일부 이용" },
      { amount: 8000, adjusted: { amount: 4000, reason: "일부 이용" } },
    ],
    [
      { amount: 8000, quoted_amount: null, adjust_reason: null },
      { amount: 8000, adjusted: null },
    ],
  ])("GET /:id 는 %o 를 %o 로 돌려준다", async (stored, expected) => {
    tables = {
      refund_requests: ok({ ...DETAIL, ...stored }),
      orders: ok(DETAIL_ORDER),
      profiles: ok([]),
    };
    setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(r.status).toBe(200);
    expect(refundDetailSchema.parse(r.body)).toMatchObject(expected);
  });

  test("GET /:id 는 그 주문의 최대 환불 금액을 싣는다", async () => {
    tables = {
      refund_requests: ok(DETAIL),
      orders: ok(DETAIL_ORDER),
      profiles: ok([]),
    };
    adminRpcs.fn_refund_max_amount = (args) => ({
      data: args.p_order_id === "o1" ? 5000 : 0,
      error: null,
    });
    setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(r.status).toBe(200);
    expect(refundDetailSchema.parse(r.body).max_refund).toBe(5000);
  });

  // "취소 상품"의 사용 횟수와 유효기간(REV-01-2#2). 구성이 여럿인 줄을 어떻게 보일지는 정해지지 않아 싣지 않는다.
  const grant = (over: object) => ({
    order_item_id: 11,
    granted_sessions: 20,
    granted_months: 1,
    validity_days: null,
    paid_amount: 8000,
    revoked_at: null,
    order_items: { list_price: 10000 },
    performance_credit_ledger: [{ delta: -2 }, { delta: -1 }],
    ...over,
  });
  test.each([
    [[grant({})], null, { used: 3, total: 20, months: 1, days: null }],
    [
      [
        grant({
          granted_sessions: null,
          granted_months: null,
          validity_days: 30,
          performance_credit_ledger: [],
        }),
      ],
      [11],
      { used: null, total: null, months: null, days: 30 },
    ],
    [
      [grant({}), grant({ order_item_id: 12 })],
      [12],
      { used: 3, total: 20, months: 1, days: null },
    ],
    [[grant({}), grant({})], null, null],
  ])(
    "GET /:id 는 부여 %o, 신청 항목 %o 의 사용 횟수와 유효기간을 %o 로 싣는다",
    async (grants, itemIds, expected) => {
      tables = {
        refund_requests: ok({ ...DETAIL, order_item_ids: itemIds }),
        orders: ok(DETAIL_ORDER),
        profiles: ok([]),
        program_access_grants: ok(grants),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(r.status).toBe(200);
      expect(refundDetailSchema.parse(r.body).pass_usage).toEqual(expected);
    },
  );

  // 카드 환불은 결제사에서 더 취소할 수 있는 금액을 넘지 못한다(REV-01-2#5). 조회가 안 되면 상한을 지어내지 않는다.
  test.each([
    ["pk1", { ok: true, json: { balanceAmount: 3000 } }, 3000],
    ["pk1", { ok: false, json: { code: "NOT_FOUND_PAYMENT" } }, null],
    [null, { ok: true, json: { balanceAmount: 3000 } }, null],
  ])(
    "GET /:id 의 provider_balance 는 결제 키 %s, 조회 답 %o 에서 %s 다",
    async (paymentKey, reply, expected) => {
      toss.fetch.mockResolvedValue({
        ok: reply.ok,
        status: reply.ok ? 200 : 404,
        json: async () => reply.json,
      });
      tables = {
        refund_requests: ok(DETAIL),
        orders: ok({ ...DETAIL_ORDER, payment_key: paymentKey }),
        profiles: ok([]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(r.status).toBe(200);
      expect(refundDetailSchema.parse(r.body).provider_balance).toBe(expected);
      expect(JSON.stringify(r.body)).not.toContain("pk1");
    },
  );

  // 현금 환급을 시작할 수 있는 신청에만 저장된 계좌를 내려 창이 미리 채운다(REV-01-2#7).
  const stored = {
    refund_bank: "88",
    refund_account: "110123456789",
    refund_holder: "결제자",
  };
  test.each([
    [
      { ...stored, status: "approved" },
      { bank: "88", account: "110123456789", holder: "결제자" },
    ],
    [{ ...stored, status: "completed" }, null],
    [{ status: "approved", refund_bank: null, refund_account: null }, null],
  ])("GET /:id 의 payer_account 는 %o 에서 %o 다", async (row, expected) => {
    tables = {
      refund_requests: ok({ ...DETAIL, ...row }),
      orders: ok(DETAIL_ORDER),
      profiles: ok([]),
    };
    setup("edit");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(refundDetailSchema.parse(r.body).payer_account).toEqual(expected);
    expect(r.body).not.toHaveProperty("refund_account");
  });

  // 결제사에 이미 보낸 금액이 있으면 창은 그 금액으로만 다시 보낸다(취소 뒤에는 balanceAmount 가 줄어 있다).
  // 전체 계좌번호는 환불을 처리하는 창의 미리 채움에만 쓴다(REV-01-2#7). 조회 권한만으로는 접근 기록 없이 내리지 않는다.
  test("GET /:id 는 조회 권한만 있으면 payer_account 를 싣지 않는다", async () => {
    tables = {
      refund_requests: ok({ ...DETAIL, ...stored }),
      orders: ok(DETAIL_ORDER),
      profiles: ok([]),
    };
    setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(r.status).toBe(200);
    expect(refundDetailSchema.parse(r.body).payer_account).toBeNull();
    expect(JSON.stringify(r.body)).not.toContain(stored.refund_account);
  });

  test.each([
    [4000, 4000],
    [null, null],
  ])(
    "GET /:id 의 sent_amount 는 보낸 금액 %s 에서 %s 다",
    async (cardSent, expected) => {
      tables = {
        refund_requests: ok({ ...DETAIL, card_sent_amount: cardSent }),
        orders: ok(DETAIL_ORDER),
        profiles: ok([]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(refundDetailSchema.parse(r.body).sent_amount).toBe(expected);
      expect(r.body).not.toHaveProperty("card_sent_amount");
    },
  );

  // 시스템이 만든 늦은 승인 환불은 결제 전액만 돌려준다(WC135). 창은 금액 조정을 막는다.
  test.each([
    [true, true],
    [false, false],
  ])(
    "GET /:id 의 amount_fixed 는 시스템 생성 %s 에서 %s 다",
    async (createdBySystem, expected) => {
      tables = {
        refund_requests: ok({
          ...DETAIL,
          created_by_system: createdBySystem,
        }),
        orders: ok(DETAIL_ORDER),
        profiles: ok([]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(refundDetailSchema.parse(r.body).amount_fixed).toBe(expected);
    },
  );

  test("GET /:id 는 관리자 메모를 읽어 돌려준다(REV-02-1#2)", async () => {
    tables = {
      refund_requests: ok({
        id: 7,
        order_id: "o1",
        order_name: "[이용권] 학습진단",
        amount: 8000,
        reason: "단순 변심",
        status: "reviewing",
        approval_status: "approved",
        reject_reason: null,
        created_at: "2026-12-01T00:00:00Z",
        user_id: "u-payer",
        student_profile_id: "u-student",
        account_parent_named: false,
        admin_memo: "통화 후 처리",
      }),
      orders: ok(null),
      profiles: ok([]),
    };
    const admin = setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(refundDetailSchema.parse(r.body).admin_memo).toBe("통화 후 처리");
    expect(
      argsOf(firstQuery(admin, "refund_requests"), "select")?.[0],
    ).toContain("admin_memo");
  });

  // 학부모 명의 계좌로 받는 환불은 송금 전에 결제한 학생에게 전화로 확인한다. 휴대폰은 그 경우에만 내려준다.
  test.each([
    [true, "010-1234-5678", "010-1234-5678"],
    [true, null, null],
    [false, "010-1234-5678", null],
  ])(
    "GET /:id 의 payer_phone 은 학부모 명의 %s, 결제자 휴대폰 %s 에서 %s 다",
    async (parentNamed, phone, expected) => {
      tables = {
        refund_requests: ok({
          id: 7,
          order_id: "o1",
          order_name: "[이용권] 학습진단",
          amount: 8000,
          reason: "단순 변심",
          status: "approved",
          approval_status: "approved",
          reject_reason: null,
          created_at: "2026-12-01T00:00:00Z",
          user_id: "u-payer",
          student_profile_id: "u-student",
          account_parent_named: parentNamed,
          admin_memo: null,
        }),
        orders: ok({
          list_amount: 10000,
          discount_amount: 2000,
          amount: 8000,
          paid_at: "2026-11-30T00:00:00Z",
        }),
        profiles: ok([
          { id: "u-payer", name: "QA학생", phone },
          { id: "u-student", name: "QA학생", phone: "010-0000-0000" },
        ]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(r.status).toBe(200);
      expect(refundDetailSchema.parse(r.body).payer_phone).toBe(expected);
    },
  );

  // 시스템이 만든 늦은 승인 환불은 결제수단(카드, 간편결제, 계좌이체, 가상계좌)과 상관없이 토스 취소로만 돌려준다(사용자 결정 2026-12-07, REV-01-2#7).
  // 토스가 취소 불가라고 답하기 전에는 현금 환급을 보이지 않는다.
  test.each([
    [{ created_by_system: true, card_cancel_refused_at: null }, {}, true],
    [
      {
        created_by_system: true,
        card_cancel_refused_at: "2026-12-07T00:00:00Z",
      },
      {},
      false,
    ],
    [
      { created_by_system: true, card_cancel_refused_at: null },
      { virtualAccount: { bank: "신한" } },
      true,
    ],
    [
      { created_by_system: true, card_cancel_refused_at: null },
      { method: "계좌이체", transfer: { bankCode: "88" } },
      true,
    ],
    // 원 결제수단으로 돌려줄 수 있으면 고객 신청도 카드 환불만이다(REV-01-2#7).
    [{ created_by_system: false, card_cancel_refused_at: null }, {}, true],
    // 토스가 계좌를 거절한 적이 있으면 현금 환급을 고를 수 있다(REV-02-1#2).
    [{ created_by_system: false, refund_account_rejections: 1 }, {}, false],
    // 학부모 명의 계좌로 받는 시스템 신청은 현금 환급으로만 처리한다(REV-02#1).
    [
      {
        created_by_system: true,
        card_cancel_refused_at: null,
        account_parent_named: true,
        admin_memo: null,
      },
      { virtualAccount: { bank: "신한" } },
      false,
    ],
  ])(
    "GET /:id 의 card_only 는 %o, raw %o 에서 %s 다",
    async (flags, raw, cardOnly) => {
      tables = {
        refund_requests: ok({
          id: 7,
          order_id: "o1",
          order_name: "[이용권] 학습진단",
          amount: 8000,
          reason: "[자동 취소 실패]",
          status: "approved",
          approval_status: "approved",
          reject_reason: null,
          created_at: "2026-12-01T00:00:00Z",
          user_id: "u-payer",
          student_profile_id: "u-student",
          account_parent_named: false,
          card_cancel_refused_at: null,
          refund_account_rejections: 0,
          admin_memo: null,
          ...flags,
        }),
        orders: ok({
          list_amount: 10000,
          discount_amount: 2000,
          amount: 8000,
          paid_at: "2026-11-30T00:00:00Z",
          raw,
          payment_key: "pk1",
        }),
        profiles: ok([]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(r.status).toBe(200);
      const detail = refundDetailSchema.parse(r.body);
      expect(detail.card_only).toBe(cardOnly);
      // 주문 raw 는 응답에 싣지 않는다.
      expect(detail.order).not.toHaveProperty("raw");
    },
  );

  // 보낸 금액이나 취소 응답이 남으면 돈이 이미 나갔을 수 있어, 계좌 거절이나 학부모 명의가 있어도 현금 환급을 내지 않는다(fn_start_cash_refund WC167).
  test.each([
    { card_sent_amount: 8000 },
    { toss_cancel: { cancelAmount: 8000 } },
  ])("GET /:id 는 %o 가 남은 신청을 card_only 로 낸다", async (stored) => {
    tables = {
      refund_requests: ok({
        ...DETAIL,
        account_parent_named: true,
        card_cancel_refused_at: "2026-12-11T00:00:00Z",
        refund_account_rejections: 1,
        ...stored,
      }),
      orders: ok({ ...DETAIL_ORDER, payment_key: "pk1" }),
      profiles: ok([]),
    };
    setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(refundDetailSchema.parse(r.body).card_only).toBe(true);
    expect(r.body).not.toHaveProperty("toss_cancel");
  });

  test("결제 승인 키가 없는 주문은 결제사에 취소를 보낼 수 없어 card_only 가 아니다(REV-01-2#7)", async () => {
    tables = {
      refund_requests: ok({
        id: 7,
        order_id: "o1",
        order_name: "[이용권] 학습진단",
        amount: 8000,
        reason: "환불",
        status: "approved",
        approval_status: "approved",
        reject_reason: null,
        created_at: "2026-12-01T00:00:00Z",
        user_id: "u-payer",
        student_profile_id: "u-student",
        account_parent_named: false,
        created_by_system: false,
        card_cancel_refused_at: null,
        refund_account_rejections: 0,
        admin_memo: null,
      }),
      orders: ok({
        list_amount: 8000,
        discount_amount: 0,
        amount: 8000,
        paid_at: "2026-11-30T00:00:00Z",
        raw: {},
        payment_key: null,
      }),
      profiles: ok([]),
    };
    setup("view");

    const r = await callRoute(route("/:id"), { query: { id: "7" } });

    expect(r.status).toBe(200);
    expect(refundDetailSchema.parse(r.body).card_only).toBe(false);
  });

  // 토스가 환불 계좌를 거절하고 아직 새 계좌를 받지 못한 신청이다. 창이 직접 받은 계좌와 현금 환급을 안내한다(REV-02#1).
  test.each([
    ["2026-12-11T00:00:00Z", true],
    [null, false],
  ])(
    "GET /:id 의 account_rejected 는 계좌 거절 시각 %s 에서 %s 다",
    async (rejectedAt, expected) => {
      tables = {
        refund_requests: ok({
          id: 7,
          order_id: "o1",
          order_name: "[이용권] 학습진단",
          amount: 8000,
          reason: "단순 변심",
          status: "approved",
          approval_status: "approved",
          reject_reason: null,
          created_at: "2026-12-01T00:00:00Z",
          user_id: "u-payer",
          student_profile_id: "u-student",
          account_parent_named: false,
          refund_account_rejected_at: rejectedAt,
          admin_memo: null,
        }),
        orders: ok({
          list_amount: 10000,
          discount_amount: 2000,
          amount: 8000,
          paid_at: "2026-11-30T00:00:00Z",
        }),
        profiles: ok([]),
      };
      setup("view");

      const r = await callRoute(route("/:id"), { query: { id: "7" } });

      expect(r.status).toBe(200);
      expect(refundDetailSchema.parse(r.body).account_rejected).toBe(expected);
      expect(r.body).not.toHaveProperty("refund_account_rejected_at");
    },
  );

  test("GET /:id 는 없는 신청이면 404 다", async () => {
    tables = { refund_requests: ok(null) };
    setup("view");
    const r = await callRoute(route("/:id"), { query: { id: "7" } });
    expect(r.status).toBe(404);
  });

  test("GET /cash-pending 은 대장의 현금처리중 건을 처리일 순으로 돌려준다", async () => {
    tables = {
      admin_refund_ledger: ok([
        {
          id: 7,
          source: "request",
          student_name: "QA학생",
          program_name: "[이용권] 학습진단",
          refund_amount: 8000,
          processed_at: "2026-12-02T00:00:00Z",
        },
        {
          id: 7,
          source: "manual",
          student_name: "QA학생",
          program_name: "[이용권] 성장설계",
          refund_amount: 5000,
          processed_at: "2026-12-03T00:00:00Z",
        },
      ]),
    };
    const admin = setup("view");

    const r = await callRoute(route("/cash-pending"));

    expect(r.status).toBe(200);
    // 두 원천의 id 는 겹칠 수 있어 줄은 (source, id) 로 가른다. 완료 처리도 source 에 맞는 라우트로 간다.
    expect(
      refundCashPendingListSchema
        .parse(r.body)
        .items.map((item) => [item.source, item.id]),
    ).toEqual([
      ["request", 7],
      ["manual", 7],
    ]);
    const query = admin.queries.find((q) => q.table === "admin_refund_ledger");
    expect(query && argsOf(query, "select")?.[0]).toContain("source");
    expect(query && argsOf(query, "eq")).toEqual(["status", "cash_pending"]);
    expect(query && argsOf(query, "order")).toEqual([
      "processed_at",
      { ascending: true },
    ]);
  });

  test("GET /cash-pending 은 줄마다 학부모 명의 계좌 여부를 원천별로 붙인다", async () => {
    tables = {
      admin_refund_ledger: ok([
        {
          id: 7,
          source: "request",
          student_name: "QA학생",
          program_name: "[이용권] 학습진단",
          refund_amount: 8000,
          processed_at: "2026-12-02T00:00:00Z",
        },
        {
          id: 7,
          source: "manual",
          student_name: "QA학생",
          program_name: "[이용권] 성장설계",
          refund_amount: 5000,
          processed_at: "2026-12-03T00:00:00Z",
        },
      ]),
      refund_requests: ok([{ id: 7, account_parent_named: true }]),
      manual_refunds: ok([{ id: 7, account_parent_named: false }]),
    };
    const admin = setup("view");

    const r = await callRoute(route("/cash-pending"));

    expect(r.status).toBe(200);
    expect(
      refundCashPendingListSchema
        .parse(r.body)
        .items.map((item) => [item.source, item.id, item.account_parent_named]),
    ).toEqual([
      ["request", 7, true],
      ["manual", 7, false],
    ]);
    const requests = admin.queries.find((q) => q.table === "refund_requests");
    expect(requests && argsOf(requests, "in")).toEqual(["id", [7]]);
    const manuals = admin.queries.find((q) => q.table === "manual_refunds");
    expect(manuals && argsOf(manuals, "in")).toEqual(["id", [7]]);
  });

  test("GET /cash-pending 은 받는 계좌를 끝 네 자리만 남기고 가려 싣는다(REV-01-2#8)", async () => {
    tables = {
      admin_refund_ledger: ok([
        {
          id: 7,
          source: "request",
          student_name: "QA학생",
          program_name: "[이용권] 학습진단",
          refund_amount: 8000,
          processed_at: "2026-12-02T00:00:00Z",
        },
        {
          id: 7,
          source: "manual",
          student_name: "QA학생",
          program_name: "[이용권] 성장설계",
          refund_amount: 5000,
          processed_at: "2026-12-03T00:00:00Z",
        },
      ]),
      refund_requests: ok([
        {
          id: 7,
          account_parent_named: false,
          refund_bank: "88",
          refund_account: "110123456789",
          refund_holder: "홍길동",
        },
      ]),
      manual_refunds: ok([
        {
          id: 7,
          account_parent_named: false,
          refund_bank: "04",
          refund_account: "0001234",
          refund_holder: "김수기",
        },
      ]),
    };
    setup("view");

    const r = await callRoute(route("/cash-pending"));

    expect(r.status).toBe(200);
    const { items } = refundCashPendingListSchema.parse(r.body);
    expect(
      items.map((item) => [
        item.refund_bank,
        item.refund_account_masked,
        item.refund_holder,
      ]),
    ).toEqual([
      ["88", "********6789", "홍길동"],
      ["04", "***1234", "김수기"],
    ]);
    expect(JSON.stringify(r.body)).not.toContain("110123456789");
  });

  test("GET /badge 는 접수, 검토중, 승인 건수를 센다", async () => {
    tables = { refund_requests: () => ({ count: 3, error: null }) };
    const admin = setup("view");

    const r = await callRoute(route("/badge"));

    expect(r.status).toBe(200);
    expect(refundBadgeSchema.parse(r.body)).toEqual({ open: 3 });
    const query = admin.queries.find((q) => q.table === "refund_requests");
    expect(query && argsOf(query, "in")).toEqual([
      "status",
      ["requested", "reviewing", "approved"],
    ]);
  });

  test("권한이 없으면 배지도 403 이다", async () => {
    setup(null);
    const r = await callRoute(route("/badge"));
    expect(r.status).toBe(403);
  });

  test("GET /counts 는 대기와 완료 건수를 센다(REV-02#3.4)", async () => {
    tables = {
      refund_requests: (query) => ({
        count: argsOf(query, "in") ? 5 : 2,
        error: null,
      }),
    };
    const admin = setup("view");

    const r = await callRoute(route("/counts"));

    expect(r.status).toBe(200);
    expect(refundCountsSchema.parse(r.body)).toEqual({
      waiting: 5,
      completed: 2,
    });
    const queries = admin.queries.filter((q) => q.table === "refund_requests");
    expect(queries).toHaveLength(2);
    // 대기는 현금처리중과 옛 처리중까지 세고, 반려는 어느 쪽도 세지 않는다. 검색어와 상태 필터는 받지 않는다.
    expect(queries.map((q) => q.calls.map((call) => call.method))).toEqual([
      ["select", "in"],
      ["select", "eq"],
    ]);
    expect(queries.map((q) => argsOf(q, "in") ?? argsOf(q, "eq"))).toEqual([
      [
        "status",
        ["requested", "reviewing", "approved", "cash_pending", "processing"],
      ],
      ["status", "completed"],
    ]);
  });

  test("권한이 없으면 건수도 403 이다", async () => {
    setup(null);
    const r = await callRoute(route("/counts"));
    expect(r.status).toBe(403);
  });

  test("GET /cash-pending/badge 는 대장의 현금처리중 건수를 센다", async () => {
    tables = { admin_refund_ledger: () => ({ count: 2, error: null }) };
    const admin = setup("view");

    const r = await callRoute(route("/cash-pending/badge"));

    expect(r.status).toBe(200);
    expect(refundBadgeSchema.parse(r.body)).toEqual({ open: 2 });
    const query = admin.queries.find((q) => q.table === "admin_refund_ledger");
    expect(query && argsOf(query, "eq")).toEqual(["status", "cash_pending"]);
  });

  test("승인 건이 현금처리중 대장 줄도 있어도 각 배지가 한 번씩만 센다", async () => {
    // 같은 신청이 refund_requests(승인)와 대장 뷰(현금처리중) 양쪽에 있는 경우.
    tables = {
      refund_requests: () => ({ count: 1, error: null }),
      admin_refund_ledger: () => ({ count: 1, error: null }),
    };
    const admin = setup("view");

    const requests = await callRoute(route("/badge"));
    const ledger = await callRoute(route("/cash-pending/badge"));

    expect(requests.body).toEqual({ open: 1 });
    expect(ledger.body).toEqual({ open: 1 });
    // 신청 내역 배지는 상태 하나당 한 번만 나열한 집합을 센다(중복 상태로 같은 건을 두 번 세지 않는다).
    const statuses = admin.queries
      .filter((q) => q.table === "refund_requests")
      .map((q) => argsOf(q, "in")?.[1] as string[]);
    expect(statuses).toHaveLength(1);
    const listed = statuses[0] ?? [];
    expect(new Set(listed).size).toBe(listed.length);
    // 대장 배지는 신청 내역 상태와 겹치지 않는 대장 쪽 현금처리중만 센다.
    expect(
      admin.queries
        .filter((q) => q.table === "admin_refund_ledger")
        .map((q) => argsOf(q, "eq")),
    ).toEqual([["status", "cash_pending"]]);
  });

  test("권한이 없으면 현금처리중 배지도 403 이다", async () => {
    setup(null);
    const r = await callRoute(route("/cash-pending/badge"));
    expect(r.status).toBe(403);
  });
});

describe("현금 환불 대기 줄의 가리지 않은 계좌번호(REV-01-2#8, REV-01#16.3)", () => {
  const get = () => callRoute(route("/cash-pending/manual/3/account"));
  const seed = () => {
    tables = {
      manual_refunds: ok({ refund_account: "110123456789" }),
      admin_access_logs: ok(null),
    };
    return setup("view");
  };

  test("현금 환불 대기 줄의 계좌번호를 준다", async () => {
    const admin = seed();

    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ refund_account: "110123456789" });
    const query = admin.queries.find((q) => q.table === "manual_refunds");
    expect(query?.calls.filter((c) => c.method === "eq")).toHaveLength(2);
  });

  test("열람은 마스킹 해제(unmask)로 남고 기록에 번호는 없다", async () => {
    const admin = seed();

    await get();

    const logged = () =>
      admin.queries.find((q) => q.table === "admin_access_logs");
    await vi.waitFor(() => expect(logged()).toBeDefined());
    const row = logged()?.calls.find((c) => c.method === "insert")?.args[0];
    expect(row).toMatchObject({
      action: "unmask",
      resource_key: "refundRequests",
      meta: {
        targetId: "3",
        route: "/api/admin/refund-requests/cash-pending/manual/3/account",
      },
    });
    expect(JSON.stringify(row)).not.toContain("6789");
  });
});

describe("현금 환불 대기 목록 내려받기 줄(REV-01-2#8, REV-01#18)", () => {
  test("전체 계좌번호를 주고 마스킹 해제로 남긴다", async () => {
    tables = {
      admin_refund_ledger: ok([
        {
          id: 3,
          source: "manual",
          student_name: "QA학생",
          program_name: "[이용권] 성장설계",
          refund_amount: 5000,
          processed_at: "2026-12-03T00:00:00Z",
        },
      ]),
      manual_refunds: ok([
        {
          id: 3,
          account_parent_named: false,
          refund_bank: "04",
          refund_account: "0001234",
          refund_holder: "홍길동",
        },
      ]),
      admin_access_logs: ok(null),
    };
    const admin = setup("download");

    const r = await callRoute(route("/cash-pending/export"));

    expect(r.status).toBe(200);
    expect(refundCashExportSchema.parse(r.body).items).toMatchObject([
      { id: 3, source: "manual", refund_account: "0001234" },
    ]);
    const logged = () =>
      admin.queries.find((q) => q.table === "admin_access_logs");
    await vi.waitFor(() => expect(logged()).toBeDefined());
    const row = logged()?.calls.find((c) => c.method === "insert")?.args[0];
    expect(row).toMatchObject({
      action: "unmask",
      resource_key: "refundRequests",
    });
  });
});

describe("GET /cash-pending/export 다운로드 권한 (A1, REV-01#18)", () => {
  const exported = () => callRoute(route("/cash-pending/export"));

  beforeEach(() => {
    tables = {
      admin_refund_ledger: ok([]),
      admin_access_logs: ok(null),
    };
  });

  test("(A1) view 만 가진 관리자는 403 이고 대장을 읽지 않는다", async () => {
    const admin = setup("view");

    const r = await exported();

    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.some((q) => q.table === "admin_refund_ledger")).toBe(
      false,
    );
  });

  // 최고 관리자는 DB 함수가 전 메뉴 edit 을 준다.
  test.each([
    ["download 권한자", "download"],
    ["최고 관리자", "edit"],
  ])("(A1) %s 는 200", async (_who, level) => {
    setup(level);

    const r = await exported();

    expect(r.status).toBe(200);
    expect(refundCashExportSchema.parse(r.body).items).toEqual([]);
  });
});

describe("PATCH /:id/memo (REV-02-1#2)", () => {
  const patch = (memo: unknown) =>
    callRoute(route("/:id/memo"), {
      method: "PATCH",
      query: { id: "7" },
      body: { memo },
    });

  // update 가 붙은 쿼리는 조건부 갱신, 아니면 그 신청이 있는지 보는 읽기다.
  const requests =
    (updated: unknown, existing: unknown = { id: 7 }): Respond =>
    (query) => ({
      data: argsOf(query, "update") ? updated : existing,
      error: null,
    });

  test("메모를 덮어쓰고, 닫히지 않은 신청만 고르는 조건부 갱신이다", async () => {
    tables = {
      refund_requests: requests({ id: 7, admin_memo: "통화 후 처리" }),
    };
    const admin = setup("edit");

    const r = await patch("통화 후 처리");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ id: 7, admin_memo: "통화 후 처리" });
    const update = firstQuery(admin, "refund_requests");
    expect(argsOf(update, "update")?.[0]).toEqual({
      admin_memo: "통화 후 처리",
    });
    expect(argsOf(update, "eq")).toEqual(["id", 7]);
    expect(argsOf(update, "not")).toEqual([
      "status",
      "in",
      "(completed,rejected)",
    ]);
    expect(argsOf(update, "neq")).toEqual(["approval_status", "rejected"]);
  });

  test("REV-02-1#2.6: 저장은 접근 기록에 수정으로 남고 메모 글은 싣지 않는다", async () => {
    tables = {
      refund_requests: requests({ id: 7, admin_memo: "통화 후 처리" }),
    };
    const admin = setup("edit");

    await patch("통화 후 처리");

    await vi.waitFor(() => {
      const log = firstQuery(admin, "admin_access_logs");
      expect(argsOf(log, "insert")?.[0]).toMatchObject({
        action: "update",
        meta: { method: "PATCH", status: 200, targetId: "7" },
      });
    });
    expect(
      JSON.stringify(argsOf(firstQuery(admin, "admin_access_logs"), "insert")),
    ).not.toContain("통화 후 처리");
  });

  test("빈 메모는 null 로 비운다", async () => {
    tables = { refund_requests: requests({ id: 7, admin_memo: null }) };
    const admin = setup("edit");

    const r = await patch("  ");

    expect(r.status).toBe(200);
    expect(argsOf(firstQuery(admin, "refund_requests"), "update")?.[0]).toEqual(
      { admin_memo: null },
    );
  });

  test("환불완료, 반려, 취소로 닫힌 신청은 409 REFUND_CLOSED 다", async () => {
    tables = { refund_requests: requests(null) };
    setup("edit");

    const r = await patch("뒤늦은 메모");

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("REFUND_CLOSED");
  });

  test("없는 신청은 404 다", async () => {
    tables = { refund_requests: requests(null, null) };
    setup("edit");

    const r = await patch("메모");

    expect(r.status).toBe(404);
  });

  test("조회 권한만 있으면 403 이고 쓰지 않는다", async () => {
    const admin = setup("view");

    const r = await patch("메모");

    expect(r.status).toBe(403);
    expect(admin.queries.map((query) => query.table)).not.toContain(
      "refund_requests",
    );
  });

  test("2000자를 넘으면 400 이고 쓰지 않는다", async () => {
    const admin = setup("edit");

    const r = await patch("가".repeat(2001));

    expect(r.status).toBe(400);
    expect(admin.queries.map((query) => query.table)).not.toContain(
      "refund_requests",
    );
  });
});

describe("POST /cash-pending/:source/:id/correct", () => {
  const post = (body: unknown, source = "request", id = "7") =>
    callRoute(route("/cash-pending/:source/:id/correct"), {
      method: "POST",
      query: { source, id },
      body,
    });

  test("사유와 함께 관리자 토큰으로 정정 함수를 부르고 정정 줄 id 를 돌려준다(REV-04#8.4)", async () => {
    rpcs.fn_correct_refund_ledger_line = () => ({ data: 31, error: null });
    setup();

    const r = await post({ reason: "  송금하지 못함  " });

    expect(r.status).toBe(200);
    expect(refundLedgerCorrectionSchema.parse(r.body)).toEqual({ id: 31 });
    expect(userRecorder.rpcCalls).toEqual([
      {
        name: "fn_correct_refund_ledger_line",
        args: { p_source: "request", p_id: 7, p_reason: "송금하지 못함" },
      },
    ]);
  });

  test("수동처리 줄도 같은 함수로 정정한다", async () => {
    rpcs.fn_correct_refund_ledger_line = () => ({ data: 32, error: null });
    setup();

    const r = await post({ reason: "계좌 오류" }, "manual", "9");

    expect(r.status).toBe(200);
    expect(userRecorder.rpcCalls[0]?.args).toEqual({
      p_source: "manual",
      p_id: 9,
      p_reason: "계좌 오류",
    });
  });

  test("사유가 비면 400 이고 함수를 부르지 않는다", async () => {
    setup();

    const r = await post({ reason: "   " });

    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain("정정 사유를 입력해주세요.");
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("처리완료이거나 이미 정정한 줄은 409 WC036 이다(REV-04#8.3)", async () => {
    rpcs.fn_correct_refund_ledger_line = () => ({
      data: null,
      error: { code: "WC036" },
    });
    setup();

    const r = await post({ reason: "송금하지 못함" });

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("WC036");
  });

  test("환불처리 권한이 없으면 403 이고 함수를 부르지 않는다(REV-04#8.4)", async () => {
    setup("view");

    const r = await post({ reason: "송금하지 못함" });

    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("DB 가 권한이 없다고 답하면 403 이다", async () => {
    rpcs.fn_correct_refund_ledger_line = () => ({
      data: null,
      error: { code: "42501" },
    });
    setup();

    const r = await post({ reason: "송금하지 못함" });

    expect(r.status).toBe(403);
  });
});

// 자동 취소 실패 신청의 지연배상금(REV-02#1.17, REV-02#1.18). 결제한 날은 2026-12-01(화), 기한은 3영업일째인 12-04(금)다.
describe("GET /:id 의 지연배상금", () => {
  const SYSTEM = {
    ...DETAIL,
    amount: 100000,
    created_by_system: true,
    status: "approved",
  };
  const ORDER = {
    ...DETAIL_ORDER,
    amount: 100000,
    list_amount: 100000,
    discount_amount: 0,
    method: "계좌이체",
    paid_at: "2026-12-01T00:00:00Z",
  };
  const PAYER = { id: "u-payer", name: "QA학부모", time_zone: "Asia/Seoul" };

  const lateOf = async () => {
    const r = await callRoute(route("/:id"), { query: { id: "7" } });
    return refundDetailSchema.parse(r.body);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T03:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("REV-02#1.17 계좌이체는 기한 다음 날부터 오늘까지 세어 15% 연이율로 올림한다", async () => {
    tables = {
      refund_requests: ok(SYSTEM),
      orders: ok(ORDER),
      profiles: ok([PAYER]),
    };
    setup("view");

    const detail = await lateOf();

    expect(detail.late_compensation).toEqual({
      route: "account",
      due_date: "2026-12-04",
      card_paid_on: null,
      late_days: 10,
      amount: 411,
      counted_through: "2026-12-14",
      sent: null,
    });
  });

  test("REV-02#1.17 가상계좌도 계좌이체와 같은 방식으로 센다", async () => {
    tables = {
      refund_requests: ok(SYSTEM),
      orders: ok({ ...ORDER, method: "가상계좌" }),
      profiles: ok([PAYER]),
    };
    setup("view");

    expect((await lateOf()).late_compensation).toMatchObject({
      route: "account",
      late_days: 10,
      amount: 411,
    });
  });

  test("REV-02#1.17 기한 안이면 일수와 금액이 0이다", async () => {
    vi.setSystemTime(new Date("2026-12-04T03:00:00Z"));
    tables = {
      refund_requests: ok(SYSTEM),
      orders: ok(ORDER),
      profiles: ok([PAYER]),
    };
    setup("view");

    expect((await lateOf()).late_compensation).toMatchObject({
      late_days: 0,
      amount: 0,
    });
  });

  test("REV-02#1.18 카드는 관리자가 넣은 대금 낸 날부터 센다", async () => {
    tables = {
      refund_requests: ok({ ...SYSTEM, card_bill_paid_on: "2026-12-10" }),
      orders: ok({ ...ORDER, method: "카드" }),
      profiles: ok([PAYER]),
    };
    setup("view");

    expect((await lateOf()).late_compensation).toMatchObject({
      route: "card",
      card_paid_on: "2026-12-10",
      late_days: 5,
      amount: 206,
    });
  });

  test("REV-02#1.18 카드는 대금 낸 날을 받기 전까지 일수가 0이다", async () => {
    tables = {
      refund_requests: ok(SYSTEM),
      orders: ok({ ...ORDER, method: "간편결제" }),
      profiles: ok([PAYER]),
    };
    setup("view");

    expect((await lateOf()).late_compensation).toMatchObject({
      route: "card",
      card_paid_on: null,
      late_days: 0,
      amount: 0,
    });
  });

  test("REV-02#1.13 반려한 신청도 기한과 지연배상금 셈이 멈추지 않는다", async () => {
    tables = {
      refund_requests: ok({
        ...SYSTEM,
        status: "rejected",
        reject_reason: "계좌 확인이 안 되었어요.",
      }),
      orders: ok(ORDER),
      profiles: ok([PAYER]),
    };
    setup("view");

    const first = await lateOf();
    vi.setSystemTime(new Date("2026-12-15T03:00:00Z"));
    const next = await lateOf();

    expect(first.status).toBe("rejected");
    expect(first.late_compensation).toMatchObject({
      due_date: "2026-12-04",
      late_days: 10,
      amount: 411,
    });
    expect(next.late_compensation).toMatchObject({
      due_date: "2026-12-04",
      late_days: 11,
      amount: 453,
    });
  });

  test("REV-02#1.17 환급을 마친 신청은 환급한 날에서 셈을 멈춘다", async () => {
    tables = {
      refund_requests: ok({
        ...SYSTEM,
        status: "completed",
        completed_at: "2026-12-08T03:00:00Z",
      }),
      orders: ok(ORDER),
      profiles: ok([PAYER]),
    };
    setup("view");

    expect((await lateOf()).late_compensation).toMatchObject({
      late_days: 4,
      counted_through: "2026-12-08",
    });
  });

  test("REV-02#1.17 지연배상금은 환불 금액과 최대 환불 금액에 넣지 않는다", async () => {
    tables = {
      refund_requests: ok(SYSTEM),
      orders: ok(ORDER),
      profiles: ok([PAYER]),
    };
    setup("view");

    const detail = await lateOf();

    expect(detail.amount).toBe(100000);
    expect(detail.max_refund).toBe(8000);
    expect(detail.adjusted).toBeNull();
  });

  test("REV-02#1.17 시스템이 만들지 않은 신청에는 지연배상금이 없다", async () => {
    tables = {
      refund_requests: ok({ ...SYSTEM, created_by_system: false }),
      orders: ok(ORDER),
      profiles: ok([PAYER]),
    };
    setup("view");

    expect((await lateOf()).late_compensation).toBeNull();
  });

  test("REV-02#1.17 시간대나 결제수단을 모르면 세지 않는다", async () => {
    tables = {
      refund_requests: ok(SYSTEM),
      orders: ok({ ...ORDER, method: "휴대폰" }),
      profiles: ok([PAYER]),
    };
    setup("view");
    expect((await lateOf()).late_compensation).toBeNull();

    tables = {
      refund_requests: ok(SYSTEM),
      orders: ok(ORDER),
      profiles: ok([]),
    };
    setup("view");
    expect((await lateOf()).late_compensation).toBeNull();
  });

  test("REV-02#1.18 보낸 기록은 계좌번호를 가리고 처리자는 이름으로 싣는다", async () => {
    tables = {
      refund_requests: ok({
        ...SYSTEM,
        status: "completed",
        completed_at: "2026-12-08T03:00:00Z",
        late_compensation: {
          amount: 164,
          late_days: 4,
          counted_through: "2026-12-08",
          sent_at: "2026-12-09T01:00:00Z",
          bank: "국민",
          account: "12345678901234",
          holder: "홍길동",
          by: "u-admin",
        },
      }),
      orders: ok(ORDER),
      profiles: ok([PAYER, { id: "u-admin", name: "처리자" }]),
    };
    setup("view");

    const detail = await lateOf();

    expect(detail.late_compensation?.sent).toEqual({
      amount: 164,
      late_days: 4,
      counted_through: "2026-12-08",
      sent_at: "2026-12-09T01:00:00Z",
      bank: "국민",
      account_masked: "**********1234",
      holder: "홍길동",
      by_name: "처리자",
    });
    expect(JSON.stringify(detail)).not.toContain("12345678901234");
  });
});

// 지연배상금 기록(REV-02#1.18). 회사 계좌에서 따로 보내는 돈이라 환불 요청, 토스 취소, 대장 줄을 만들지 않고 신청 행에만 남긴다.
describe("지연배상금 쓰기", () => {
  const SYSTEM = {
    id: 7,
    created_by_system: true,
    status: "completed",
    order_id: "o1",
    user_id: "u-payer",
    amount: 100000,
    completed_at: "2026-12-08T03:00:00Z",
    card_bill_paid_on: null,
    late_compensation: null,
  };
  const ORDER = { method: "계좌이체", paid_at: "2026-12-01T00:00:00Z" };
  const PEOPLE = [
    { id: "u-payer", name: "QA학부모", time_zone: "Asia/Seoul" },
    { id: "admin-1", name: "처리자" },
  ];
  const BODY = { bank: "국민", account: "12345678901234", holder: "홍길동" };

  const updateQuery = (admin: ReturnType<typeof setup>) => {
    const query = admin.queries.find(
      (q) => q.table === "refund_requests" && argsOf(q, "update"),
    );
    if (!query) throw new Error("refund_requests 갱신이 없습니다");
    return query;
  };

  // update 가 붙은 쿼리는 조건부 갱신, 아니면 신청을 읽는 쿼리다.
  const requests =
    (read: unknown, updated: unknown = { id: 7 }): Respond =>
    (query) => ({
      data: argsOf(query, "update") ? updated : read,
      error: null,
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T01:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("PATCH /:id/card-paid-on", () => {
    const patch = (body: unknown) =>
      callRoute(route("/:id/card-paid-on"), {
        method: "PATCH",
        query: { id: "7" },
        body,
      });

    test("REV-02#1.18 카드 건의 대금 낸 날을 날짜로 저장한다", async () => {
      tables = {
        refund_requests: requests(SYSTEM, {
          id: 7,
          card_bill_paid_on: "2026-12-05",
        }),
        orders: ok({ ...ORDER, method: "카드" }),
      };
      const admin = setup("edit");

      const r = await patch({ date: "2026-12-05" });

      expect(r.status).toBe(200);
      expect(r.body).toEqual({ id: 7, card_bill_paid_on: "2026-12-05" });
      const update = updateQuery(admin);
      expect(argsOf(update, "update")?.[0]).toEqual({
        card_bill_paid_on: "2026-12-05",
      });
      expect(argsOf(update, "eq")).toEqual(["id", 7]);
      expect(argsOf(update, "is")).toEqual(["late_compensation", null]);
    });

    test("REV-02#1.18 계좌이체 건은 대금 낸 날을 받지 않는다", async () => {
      tables = { refund_requests: requests(SYSTEM), orders: ok(ORDER) };
      const admin = setup("edit");

      const r = await patch({ date: "2026-12-05" });

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("LATE_COMPENSATION_NOT_APPLICABLE");
      expect(
        admin.queries.some(
          (q) => q.table === "refund_requests" && argsOf(q, "update"),
        ),
      ).toBe(false);
    });

    test("REV-02#1.18 시스템이 만들지 않은 신청은 409 다", async () => {
      tables = {
        refund_requests: requests({ ...SYSTEM, created_by_system: false }),
        orders: ok({ ...ORDER, method: "카드" }),
      };
      setup("edit");

      const r = await patch({ date: "2026-12-05" });

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("LATE_COMPENSATION_NOT_APPLICABLE");
    });

    test("REV-02#1.18 이미 보낸 기록이 있으면 날짜를 못 고친다", async () => {
      tables = {
        refund_requests: requests(SYSTEM, null),
        orders: ok({ ...ORDER, method: "카드" }),
      };
      setup("edit");

      const r = await patch({ date: "2026-12-05" });

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("LATE_COMPENSATION_SENT");
    });

    test("없는 신청은 404, 날짜 형식이 틀리면 400, 보기 권한뿐이면 403 이다", async () => {
      tables = { refund_requests: requests(null) };
      setup("edit");
      expect((await patch({ date: "2026-12-05" })).status).toBe(404);
      expect((await patch({ date: "12/05" })).status).toBe(400);

      setup("view");
      expect((await patch({ date: "2026-12-05" })).status).toBe(403);
    });
  });

  describe("POST /:id/late-compensation", () => {
    const post = (body: unknown = BODY) =>
      callRoute(route("/:id/late-compensation"), {
        method: "POST",
        query: { id: "7" },
        body,
      });

    const updateOf = (admin: ReturnType<typeof setup>) =>
      admin.queries.find(
        (q) => q.table === "refund_requests" && argsOf(q, "update"),
      );

    test("REV-02#1.18 보낸 금액과 일수는 서버가 다시 세고 계좌, 처리자, 보낸 때를 함께 남긴다", async () => {
      tables = {
        refund_requests: requests(SYSTEM),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      const admin = setup("edit");

      const r = await post();

      expect(r.status).toBe(200);
      expect(lateCompensationSentSchema.parse(r.body)).toEqual({
        amount: 165,
        late_days: 4,
        counted_through: "2026-12-08",
        sent_at: "2026-12-09T01:00:00.000Z",
        bank: "국민",
        account_masked: "**********1234",
        holder: "홍길동",
        by_name: "처리자",
      });
      const update = updateQuery(admin);
      expect(argsOf(update, "update")?.[0]).toEqual({
        late_compensation: {
          amount: 165,
          late_days: 4,
          counted_through: "2026-12-08",
          sent_at: "2026-12-09T01:00:00.000Z",
          ...BODY,
          by: "admin-1",
        },
      });
      expect(JSON.stringify(r.body)).not.toContain("12345678901234");
    });

    test("REV-02#1.18 기록은 환불 요청, 토스 취소, 대장 줄을 만들지 않는다", async () => {
      tables = {
        refund_requests: requests(SYSTEM),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      const admin = setup("edit");

      await post();

      expect(userRecorder.rpcCalls).toEqual([]);
      expect(toss.fetch).not.toHaveBeenCalled();
      const written = admin.queries
        .filter((q) =>
          q.calls.some((c) => c.method === "update" || c.method === "insert"),
        )
        .map((q) => q.table);
      expect(written).not.toContain("refund_manual_entries");
      expect(written.filter((table) => table !== "admin_access_logs")).toEqual([
        "refund_requests",
      ]);
    });

    test("REV-02#1.18 한 번만 남기고, 한 문장짜리 조건부 갱신이다", async () => {
      tables = {
        refund_requests: requests(SYSTEM),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      const admin = setup("edit");

      await post();

      const update = updateQuery(admin);
      expect(argsOf(update, "eq")).toEqual(["id", 7]);
      expect(
        update?.calls.filter((c) => c.method === "eq").map((c) => c.args),
      ).toEqual([
        ["id", 7],
        ["status", "completed"],
        ["created_by_system", true],
      ]);
      expect(argsOf(update, "is")).toEqual(["late_compensation", null]);
    });

    test("REV-02#1.18 같은 신청에 두 번째 기록은 409 LATE_COMPENSATION_SENT 다", async () => {
      tables = {
        refund_requests: requests(
          { ...SYSTEM, late_compensation: { amount: 165 } },
          null,
        ),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      const admin = setup("edit");

      const r = await post();

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("LATE_COMPENSATION_SENT");
      expect(updateOf(admin)).toBeUndefined();
    });

    test("REV-02#1.18 읽은 뒤 다른 요청이 먼저 남기면 갱신이 비어 409 다", async () => {
      tables = {
        refund_requests: requests(SYSTEM, null),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      setup("edit");

      const r = await post();

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("LATE_COMPENSATION_SENT");
    });

    test("REV-02#1.18 환급을 마치지 않은 신청은 409 REFUND_NOT_COMPLETED 다", async () => {
      tables = {
        refund_requests: requests({ ...SYSTEM, status: "rejected" }),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      const admin = setup("edit");

      const r = await post();

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("REFUND_NOT_COMPLETED");
      expect(updateOf(admin)).toBeUndefined();
    });

    test("REV-02#1.17 기한 안에 환급해 보낼 돈이 0이면 409 LATE_COMPENSATION_NONE 이다", async () => {
      tables = {
        refund_requests: requests({
          ...SYSTEM,
          completed_at: "2026-12-04T03:00:00Z",
        }),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      const admin = setup("edit");

      const r = await post();

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("LATE_COMPENSATION_NONE");
      expect(updateOf(admin)).toBeUndefined();
    });

    test("REV-02#1.17 시스템이 만들지 않은 신청은 409 LATE_COMPENSATION_NOT_APPLICABLE 이다", async () => {
      tables = {
        refund_requests: requests({ ...SYSTEM, created_by_system: false }),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      setup("edit");

      const r = await post();

      expect(r.status).toBe(409);
      expect(problemCode(r.body)).toBe("LATE_COMPENSATION_NOT_APPLICABLE");
    });

    test("계좌가 비면 400, 보기 권한뿐이면 403, 없는 신청은 404 다", async () => {
      tables = {
        refund_requests: requests(null),
        orders: ok(ORDER),
        profiles: ok(PEOPLE),
      };
      setup("edit");
      expect((await post({ ...BODY, account: " " })).status).toBe(400);
      expect((await post()).status).toBe(404);

      setup("view");
      expect((await post()).status).toBe(403);
    });
  });
});
