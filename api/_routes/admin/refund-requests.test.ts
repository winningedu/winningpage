// /api/admin/refund-requests 계약 검증. 상태 전이와 현금 환급은 관리자 본인 토큰으로 RPC 를 부르고, WC 오류는 정해진 problem 코드로 바꾼다.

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
  refundBadgeSchema,
  refundCashPendingListSchema,
  refundDetailSchema,
  refundRowSchema,
} from "#shared/refund/contract.js";

// 감사 행을 실제로 적재하게 한다(vitest.setup.ts 는 기본으로 끈다).
vi.unmock("#api/_lib/accessLog/adminWrite.js");

import { app } from "#api/_routes/app.js";

const route = (path: string) => ({
  app,
  path: `/api/admin/refund-requests${path}`,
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
  test("POST /:id/cash 는 현금 환급 등록 함수를 부른다", async () => {
    rpcs.fn_start_cash_refund = () => ({
      data: { id: 7, status: "cash_pending" },
      error: null,
    });
    setup();

    const r = await callRoute(route("/:id/cash"), {
      method: "POST",
      query: { id: "7" },
      body: {},
    });

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: 7, status: "cash_pending" });
    expect(userRecorder.rpcCalls).toEqual([
      { name: "fn_start_cash_refund", args: { p_refund_request_id: 7 } },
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
      body: {},
    });
    expect(r.status).toBe(status);
    expect(problemCode(r.body)).toBe(code);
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
    [{ created_by_system: false, card_cancel_refused_at: null }, {}, false],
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
          admin_memo: null,
          ...flags,
        }),
        orders: ok({
          list_amount: 10000,
          discount_amount: 2000,
          amount: 8000,
          paid_at: "2026-11-30T00:00:00Z",
          raw,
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

  test("GET /badge 는 접수와 검토중 건수를 센다", async () => {
    tables = { refund_requests: () => ({ count: 3, error: null }) };
    const admin = setup("view");

    const r = await callRoute(route("/badge"));

    expect(r.status).toBe(200);
    expect(refundBadgeSchema.parse(r.body)).toEqual({ open: 3 });
    const query = admin.queries.find((q) => q.table === "refund_requests");
    expect(query && argsOf(query, "in")).toEqual([
      "status",
      ["requested", "reviewing"],
    ]);
  });

  test("권한이 없으면 배지도 403 이다", async () => {
    setup(null);
    const r = await callRoute(route("/badge"));
    expect(r.status).toBe(403);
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
