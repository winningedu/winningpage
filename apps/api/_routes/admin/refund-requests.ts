// /api/admin/refund-requests 아래 환불 신청 처리 라우트. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/refund-requests", refundRequests) 로 붙인다.
// 요청 검증과 응답 모양은 packages/shared/refund/contract.ts 를 따른다. 글자 그대로인 /badge, /cash-pending 은 /:id 보다 먼저 등록한다.
// 상태 전이와 현금 환급 함수는 auth.uid() 로 is_admin() 과 처리자를 보므로 관리자 본인 토큰 클라이언트로 부른다.
// 함수가 행을 잠그고 출발 상태를 확인하는 조건부 갱신이라 같은 요청을 두 번 보내도 두 번 바뀌지 않는다(두 번째는 409 WC036).
// 카드 환불(토스 결제취소)은 apps/api/_routes/payment/complete-refund.ts 가 맡는다. 권한: 메뉴 refundRequests, GET 은 view, 쓰기는 edit.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@winning/core/db/database.types.js";
import { ymdIn } from "@winning/core/time/day.js";
import {
  REFUND_BADGE_STATUSES,
  REFUND_WAITING_STATUSES,
  type RefundBadge,
  type RefundCardPaidOn,
  type RefundCashAccount,
  type RefundCashExport,
  type RefundCashPendingList,
  type RefundCounts,
  type RefundDetail,
  type RefundLateCompensationSent,
  type RefundLedgerCorrection,
  type RefundMemo,
  type RefundRow,
  refundCardPaidOnBody,
  refundCardPaidOnSchema,
  refundCashAccountParams,
  refundCashBody,
  refundCashCompleteBody,
  refundCashExportSchema,
  refundCashPendingListSchema,
  refundIdParams,
  refundLateCompensationBody,
  refundLedgerCorrectBody,
  refundLedgerCorrectionSchema,
  refundMemoBody,
  refundMemoSchema,
  refundRowSchema,
  refundTransitionBody,
} from "@winning/shared/refund/contract.js";
import { hasSectionPermission } from "#api/_lib/adminPermission.js";
import { admin, userClient } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  ALREADY_HANDLED,
  refundAmountProblem,
} from "#api/_lib/refund/amountProblem.js";
import { withdrawalRefundDueDate } from "#api/_lib/refund/dueDate.js";
import {
  lateCompensationAt,
  lateCompensationRecordSchema,
  lateCompensationRoute,
  maskAccount,
} from "#api/_lib/refund/lateCompensation.js";
import { readProviderBalance } from "#api/_lib/refund/manualCard.js";
import { readRequestPassUsage } from "#api/_lib/refund/passUsage.js";

interface CashKey {
  source: string;
  id: number;
}

interface CashAccount {
  account_parent_named: boolean;
  refund_bank: string | null;
  refund_account: string | null;
  refund_holder: string | null;
}

interface RpcProblem {
  status: 400 | 403 | 404 | 409;
  code: string;
  message: string;
}

function lateNotApplicable(): ProblemError {
  return new ProblemError(
    409,
    "자동 취소에 실패한 신청에서 결제수단과 시간대를 아는 건만 지연배상금을 셉니다.",
    "LATE_COMPENSATION_NOT_APPLICABLE",
  );
}

function lateSent(): ProblemError {
  return new ProblemError(
    409,
    "이미 지연배상금을 보낸 기록이 있습니다.",
    "LATE_COMPENSATION_SENT",
  );
}

/** 지연배상금을 쓰기 전에 신청과 주문의 결제수단, 결제 시각을 읽는다. 없는 신청은 404 다. */
async function readLateTarget(db: SupabaseClient<Database>, id: number) {
  const { data: request, error } = await db
    .from("refund_requests")
    .select(
      "id, created_by_system, status, order_id, user_id, amount, completed_at, card_bill_paid_on, late_compensation",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("refund_requests read failed");
  if (!request) throw notFound("환불 신청");
  const order = await db
    .from("orders")
    .select("method, paid_at")
    .eq("id", request.order_id)
    .maybeSingle();
  if (order.error) throw new Error("orders read failed");
  return { request, order: order.data };
}

/** 현금 환급을 시작할 수 있는 상태다(fn_start_cash_refund 의 WC036 판정과 같다). */
const CASH_STARTABLE = new Set(["approved", "processing"]);

// 함수가 던지는 SQLSTATE 와 화면에 보일 문구. 여기 없는 오류는 500 으로 둔다(내부 정보가 섞일 수 있다).
const RPC_ERRORS: Record<string, RpcProblem> = {
  "42501": {
    status: 403,
    code: "FORBIDDEN",
    message: "관리자만 처리할 수 있어요.",
  },
  WC026: {
    status: 404,
    code: "REFUND_NOT_FOUND",
    message: "환불 신청을 찾을 수 없습니다.",
  },
  WC010: {
    status: 404,
    code: "ORDER_NOT_FOUND",
    message: "주문을 찾을 수 없습니다.",
  },
  WC035: {
    status: 409,
    code: "WC035",
    message: "아직 학부모가 승인하지 않은 환불 신청입니다.",
  },
  WC036: {
    status: 409,
    code: "WC036",
    message:
      "지금 상태에서는 이 처리를 할 수 없습니다. 목록을 새로 불러와 주세요.",
  },
  WC037: {
    status: 409,
    code: "WC037",
    message: "결제 금액보다 많이 환불할 수 없습니다.",
  },
  WC039: {
    status: 409,
    code: "WC039",
    message:
      "신청 이후 이용이 늘어 환불 금액이 달라졌습니다. 반려 후 다시 신청받아 주세요.",
  },
  WC132: {
    status: 409,
    code: "WC132",
    message:
      "토스 결제 취소로 돌려줄 수 있는 결제입니다. 토스가 취소할 수 없다고 답한 뒤에만 현금 환급할 수 있습니다.",
  },
  WC167: {
    status: 409,
    code: "WC167",
    message:
      "카드 환불 결과를 확인하지 못했어요. 카드 환불을 다시 눌러 확인해 주세요.",
  },
  WC135: {
    status: 409,
    code: "WC135",
    message:
      "늦은 결제를 돌려주는 시스템 환불은 결제 금액 전액으로만 처리할 수 있습니다.",
  },
  WC058: {
    status: 400,
    code: "WC058",
    message: "환불 계좌 정보를 모두 입력해주세요.",
  },
  "22023": {
    status: 400,
    code: "REFUND_CORRECTION_INVALID",
    message: "정정 사유를 입력해주세요.",
  },
  WC130: {
    status: 400,
    code: "WC130",
    message: "송금증 또는 송금 내역을 입력해주세요.",
  },
};

function throwRpcError(error: { code?: string }): never {
  const mapped = error.code ? RPC_ERRORS[error.code] : undefined;
  if (!mapped) throw new Error("refund rpc failed");
  throw new ProblemError(mapped.status, mapped.message, mapped.code);
}

const CASH_SOURCE_TABLES = {
  request: "refund_requests",
  manual: "manual_refunds",
} as const;

const cashKey = (row: CashKey) => `${row.source}:${row.id}`;

// 계좌번호는 끝 네 자리만 보이고 나머지는 * 로 가린다(REV-01-2#8). 네 자리 이하는 전부 가린다.
const maskCashAccount = (account: string | null | undefined) => {
  if (!account) return null;
  const shown = account.length > 4 ? account.slice(-4) : "";
  return `${"*".repeat(account.length - shown.length)}${shown}`;
};

// 대장 뷰에는 받는 계좌와 명의가 없어 원천 테이블에서 읽는다. 두 원천의 id 는 겹칠 수 있어 따로 읽는다.
const cashAccountsOf = async (
  db: SupabaseClient<Database>,
  rows: CashKey[],
) => {
  const accounts = new Map<string, CashAccount>();
  await Promise.all(
    (["request", "manual"] as const).map(async (source) => {
      const ids = rows
        .filter((row) => row.source === source)
        .map((row) => row.id);
      if (ids.length === 0) return;
      const table = CASH_SOURCE_TABLES[source];
      const { data, error } = await db
        .from(table)
        .select(
          "id, account_parent_named, refund_bank, refund_account, refund_holder",
        )
        .in("id", ids);
      if (error) throw new Error(`${table} read failed`);
      for (const account of data ?? []) {
        accounts.set(cashKey({ source, id: account.id }), account);
      }
    }),
  );
  return accounts;
};

// 대장 뷰의 현금처리중 줄(처리일이 이른 것부터)에 원천의 명의와 받는 계좌를 붙인다. 목록과 내려받기가 같이 쓴다.
const readCashPending = async (db: SupabaseClient<Database>) => {
  const { data, error } = await db
    .from("admin_refund_ledger")
    .select(
      "id, source, student_name, program_name, refund_amount, processed_at",
    )
    .eq("status", "cash_pending")
    .order("processed_at", { ascending: true });
  if (error) throw new Error("cash pending read failed");
  // source 는 gen:types 를 다시 돌리기 전까지 생성 타입의 대장 뷰에 없어 zod 로 검증해 모양을 정한다.
  const rows = (data ?? []) as { id: number; source: string }[];
  const accounts = await cashAccountsOf(db, rows);
  return rows.map((row) => {
    const account = accounts.get(cashKey(row));
    return {
      ...row,
      account_parent_named: account?.account_parent_named ?? false,
      refund_bank: account?.refund_bank ?? null,
      refund_account: account?.refund_account ?? null,
      refund_holder: account?.refund_holder ?? null,
    };
  });
};

const viewGuard = admin({
  permission: { key: "refundRequests" },
  unhandledMessage: "환불 신청을 불러오지 못했어요.",
  logLabel: "[admin/refund-requests]",
});
const editGuard = admin({
  permission: { key: "refundRequests", level: "edit" },
  unhandledMessage: "환불 신청을 처리하지 못했어요.",
  logLabel: "[admin/refund-requests]",
});

// 가리지 않은 계좌번호를 여는 길이라 접근 기록에 마스킹 해제로 남긴다(REV-01-2#8, REV-01#16.3).
const accountGuard = admin({
  permission: { key: "refundRequests" },
  audit: { action: "unmask" },
  unhandledMessage: "계좌번호를 불러오지 못했어요.",
  logLabel: "[admin/refund-requests/cash-pending/account]",
});

// 원본 계좌번호를 파일로 가져가는 길은 조회와 따로 다운로드 권한을 요구한다(REV-01#18).
const exportGuard = admin({
  permission: { key: "refundRequests", level: "download" },
  audit: { action: "unmask" },
  unhandledMessage: "계좌번호를 불러오지 못했어요.",
  logLabel: "[admin/refund-requests/cash-pending/export]",
});

export const refundRequests = adminFactory
  .createApp()
  // GET /badge: 메뉴 배지 건수(REV-01#2, 접수, 검토중, 승인).
  .get("/badge", viewGuard, async (c) => {
    const { count, error } = await c.var.supabaseAdmin
      .from("refund_requests")
      .select("id", { count: "exact", head: true })
      .in("status", [...REFUND_BADGE_STATUSES]);
    if (error) throw new Error("refund badge count failed");
    return c.json({ open: count ?? 0 } satisfies RefundBadge);
  })
  .all("/badge", methodNotAllowed("GET"))
  // GET /counts: 목록 맨 위 대기, 완료 상태 박스(REV-02#3.4). 검색어와 상태 필터를 받지 않는 전체 건수다.
  .get("/counts", viewGuard, async (c) => {
    const count = () =>
      c.var.supabaseAdmin
        .from("refund_requests")
        .select("id", { count: "exact", head: true });
    const [waiting, completed] = await Promise.all([
      count().in("status", [...REFUND_WAITING_STATUSES]),
      count().eq("status", "completed"),
    ]);
    if (waiting.error || completed.error) {
      throw new Error("refund status count failed");
    }
    return c.json({
      waiting: waiting.count ?? 0,
      completed: completed.count ?? 0,
    } satisfies RefundCounts);
  })
  .all("/counts", methodNotAllowed("GET"))
  // GET /cash-pending/badge: 「환불 처리 대장」 메뉴 배지 건수(REV-01#2, 대장 뷰의 현금처리중).
  .get("/cash-pending/badge", viewGuard, async (c) => {
    const { count, error } = await c.var.supabaseAdmin
      .from("admin_refund_ledger")
      .select("id", { count: "exact", head: true })
      .eq("status", "cash_pending");
    if (error) throw new Error("refund ledger badge count failed");
    return c.json({ open: count ?? 0 } satisfies RefundBadge);
  })
  .all("/cash-pending/badge", methodNotAllowed("GET"))
  // GET /cash-pending: 현금 환불 완료 처리 대기 목록(REV-01-2#8). 대장 뷰의 현금처리중 건, 처리일이 이른 것부터.
  .get("/cash-pending", viewGuard, async (c) => {
    const rows = await readCashPending(c.var.supabaseAdmin);
    return c.json(
      refundCashPendingListSchema.parse({
        items: rows.map(({ refund_account, ...row }) => ({
          ...row,
          refund_account_masked: maskCashAccount(refund_account),
        })),
      }) satisfies RefundCashPendingList,
    );
  })
  .all("/cash-pending", methodNotAllowed("GET"))
  // 내려받는 파일에는 전체 번호가 실려 마스킹 해제로 남긴다(REV-01-2#8, REV-01#18).
  .get("/cash-pending/export", exportGuard, async (c) => {
    return c.json(
      refundCashExportSchema.parse({
        items: await readCashPending(c.var.supabaseAdmin),
      }) satisfies RefundCashExport,
    );
  })
  .all("/cash-pending/export", methodNotAllowed("GET"))
  .get(
    "/cash-pending/:source/:id/account",
    accountGuard,
    validate("param", refundCashAccountParams),
    async (c) => {
      const { source, id } = c.req.valid("param");
      const { data, error } = await c.var.supabaseAdmin
        .from(CASH_SOURCE_TABLES[source])
        .select("refund_account")
        .eq("id", id)
        .eq("status", "cash_pending")
        .maybeSingle();
      if (error) throw new Error("cash account read failed");
      if (!data?.refund_account) throw notFound("환불 계좌");
      return c.json({
        refund_account: data.refund_account,
      } satisfies RefundCashAccount);
    },
  )
  .all("/cash-pending/:source/:id/account", methodNotAllowed("GET"))
  // POST /cash-pending/:source/:id/correct { reason }: 송금하지 못한 현금처리중 줄을 음수 정정 줄로 거둔다(REV-04#8). 환불처리 권한과 사유가 필요하다.
  .post(
    "/cash-pending/:source/:id/correct",
    editGuard,
    idempotency(),
    validate("param", refundCashAccountParams),
    validate("json", refundLedgerCorrectBody),
    async (c) => {
      const { source, id } = c.req.valid("param");
      const { data, error } = await userClient(c).rpc(
        "fn_correct_refund_ledger_line",
        { p_source: source, p_id: id, p_reason: c.req.valid("json").reason },
      );
      if (error) throwRpcError(error);
      return c.json({
        id: refundLedgerCorrectionSchema.shape.id.parse(data),
      } satisfies RefundLedgerCorrection);
    },
  )
  .all("/cash-pending/:source/:id/correct", methodNotAllowed("POST"))
  // GET /:id: 환불 금액 계산 창과 환불 신청 상세가 쓰는 한 건. 결제자, 이용 학생 이름과 주문의 정상가, 할인, 판매가를 붙인다.
  .get("/:id", viewGuard, validate("param", refundIdParams), async (c) => {
    const db = c.var.supabaseAdmin;
    const { id } = c.req.valid("param");
    const { data: request, error } = await db
      .from("refund_requests")
      .select(
        "id, order_id, order_name, amount, reason, status, approval_status, reject_reason, created_at, user_id, requested_by, student_profile_id, account_parent_named, quoted_amount, adjust_reason, card_sent_amount, order_item_ids, created_by_system, card_cancel_refused_at, refund_account_rejected_at, refund_account_rejections, toss_cancel, refund_bank, refund_account, refund_holder, admin_memo, within_withdrawal, completed_at, card_bill_paid_on, late_compensation",
      )
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error("refund_requests read failed");
    if (!request) throw notFound("환불 신청");

    // 결제한 사람은 주문의 user_id 라 신청자와 다를 수 있어 주문을 먼저 읽고 이름을 읽는다(REV-02-1#1).
    const sentRecord = lateCompensationRecordSchema.safeParse(
      request.late_compensation,
    );
    const orderRead = await db
      .from("orders")
      .select(
        "user_id, list_amount, discount_amount, amount, paid_at, payment_key, method",
      )
      .eq("id", request.order_id)
      .maybeSingle();
    const [names, maxRefund] = await Promise.all([
      db
        .from("profiles")
        .select("id, name, phone, time_zone")
        .in(
          "id",
          [
            request.user_id,
            request.student_profile_id,
            orderRead.data?.user_id,
            sentRecord.data?.by,
          ].filter((profileId): profileId is string => Boolean(profileId)),
        ),
      db.rpc("fn_refund_max_amount", { p_order_id: request.order_id }),
    ]);
    const order = orderRead;
    if (order.error) throw new Error("orders read failed");
    if (names.error) throw new Error("profiles read failed");
    if (maxRefund.error) throw new Error("fn_refund_max_amount failed");
    const nameOf = (profileId: string | null | undefined) =>
      names.data?.find((profile) => profile.id === profileId)?.name ?? null;

    const {
      user_id,
      requested_by,
      student_profile_id,
      created_by_system,
      card_cancel_refused_at,
      refund_account_rejected_at,
      refund_account_rejections,
      quoted_amount,
      adjust_reason,
      card_sent_amount = null,
      toss_cancel = null,
      order_item_ids = null,
      refund_bank,
      refund_account,
      refund_holder,
      within_withdrawal,
      completed_at,
      card_bill_paid_on,
      late_compensation: _lateRecord,
      ...rest
    } = request;
    // 요청일은 신청한 순간을 결제한 사람의 시간대로 자른 날이다(REV-01-2#6). 시간대를 모르면 기한을 세지 않는다.
    const payerZone = names.data?.find(
      (profile) => profile.id === user_id,
    )?.time_zone;
    // 전체 계좌번호는 환불을 처리하는 창의 미리 채움에만 쓰여 처리 권한(edit)이 있는 관리자에게만 싣는다(REV-01-2#7, #8).
    const payerAccount =
      CASH_STARTABLE.has(rest.status) &&
      refund_bank &&
      refund_account &&
      refund_holder &&
      (await hasSectionPermission(
        db,
        c.var.userId as string,
        "refundRequests",
        "edit",
        c.var.effectivePermissions,
      ))
        ? {
            bank: refund_bank,
            account: refund_account,
            holder: refund_holder,
          }
        : null;
    const {
      payment_key = null,
      user_id: orderPayerId,
      method: orderMethod = null,
      ...orderAmounts
    } = order.data ?? {};
    // 지연배상금은 시스템이 만든 신청에서만 세고, 시간대나 결제수단을 모르면 세지 않는다(REV-02#1.17, #1.18).
    const late =
      created_by_system && payerZone && order.data?.paid_at
        ? lateCompensationAt(
            {
              method: orderMethod,
              paidAt: order.data.paid_at,
              completedAt: completed_at ?? null,
              cardPaidOn: card_bill_paid_on ?? null,
              zone: payerZone,
              now: new Date(),
            },
            request.amount,
          )
        : null;
    return c.json({
      ...rest,
      // "환불 금액" 줄은 약관 기준 금액이고 창에서 조정한 금액은 따로 싣는다(REV-01-2#5, #6).
      amount: quoted_amount ?? request.amount,
      adjusted: adjust_reason
        ? { amount: request.amount, reason: adjust_reason }
        : null,
      sent_amount: card_sent_amount,
      payer_account: payerAccount,
      requester_name: nameOf(requested_by),
      requester_role:
        requested_by === student_profile_id ? "student" : "parent",
      payer_name: nameOf(orderPayerId),
      student_name: nameOf(student_profile_id),
      // 결제한 학생에게 전화로 계좌를 확인하는 학부모 명의 신청에만 휴대폰을 내려준다.
      payer_phone: request.account_parent_named
        ? (names.data?.find((profile) => profile.id === user_id)?.phone ?? null)
        : null,
      // 현금 환급은 원 결제수단으로 돌려줄 수 없을 때만이다(REV-01-2#7). fn_start_cash_refund WC167, WC132 와 같은 판정.
      card_only:
        card_sent_amount !== null ||
        toss_cancel !== null ||
        (!request.account_parent_named &&
          card_cancel_refused_at === null &&
          refund_account_rejections === 0 &&
          Boolean(payment_key)),
      amount_fixed: created_by_system === true,
      account_rejected: Boolean(refund_account_rejected_at),
      max_refund: maxRefund.data,
      provider_balance: await readProviderBalance(payment_key),
      order: order.data ? (orderAmounts as RefundDetail["order"]) : null,
      pass_usage: await readRequestPassUsage(
        db,
        request.order_id,
        order_item_ids,
      ),
      refund_due_date:
        within_withdrawal && payerZone
          ? withdrawalRefundDueDate(ymdIn(rest.created_at, payerZone))
          : null,
      late_compensation: late
        ? {
            route: late.route,
            due_date: late.dueOn,
            card_paid_on: late.cardPaidOn,
            late_days: sentRecord.data?.late_days ?? late.lateDays,
            amount: sentRecord.data?.amount ?? late.amount,
            counted_through:
              sentRecord.data?.counted_through ?? late.countedThrough,
            sent: sentRecord.data
              ? {
                  amount: sentRecord.data.amount,
                  late_days: sentRecord.data.late_days,
                  counted_through: sentRecord.data.counted_through,
                  sent_at: sentRecord.data.sent_at,
                  bank: sentRecord.data.bank,
                  account_masked: maskAccount(sentRecord.data.account),
                  holder: sentRecord.data.holder,
                  by_name: nameOf(sentRecord.data.by),
                }
              : null,
          }
        : null,
    } satisfies RefundDetail);
  })
  .all("/:id", methodNotAllowed("GET"))
  // PATCH /:id/memo { memo }: 관리자 메모 저장(REV-02-1#2). 환불완료와 반려(학부모 반려 포함)로 닫힌 신청은 쓰지 않는다.
  // 조건부 갱신 한 문장이라 저장 중에 신청이 닫혀도 닫힌 행은 바뀌지 않는다. 값을 덮어쓰므로 같은 요청을 다시 보내도 결과가 같다.
  .patch(
    "/:id/memo",
    editGuard,
    validate("param", refundIdParams),
    validate("json", refundMemoBody),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const { memo } = c.req.valid("json");
      const { data, error } = await db
        .from("refund_requests")
        .update({ admin_memo: memo.trim() === "" ? null : memo })
        .eq("id", id)
        .not("status", "in", "(completed,rejected)")
        .neq("approval_status", "rejected")
        .select("id, admin_memo")
        .maybeSingle();
      if (error) throw new Error("refund memo update failed");
      if (data) {
        return c.json(refundMemoSchema.parse(data) satisfies RefundMemo);
      }
      const existing = await db
        .from("refund_requests")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (existing.error) throw new Error("refund_requests read failed");
      if (!existing.data) throw notFound("환불 신청");
      throw new ProblemError(
        409,
        "닫힌 환불 신청의 메모는 고칠 수 없습니다.",
        "REFUND_CLOSED",
      );
    },
  )
  .all("/:id/memo", methodNotAllowed("PATCH"))
  // PATCH /:id/card-paid-on { date }: 카드와 간편결제 건에서 결제한 사람이 카드 대금을 낸 날을 달력 날짜로 저장한다(REV-02#1.18).
  // 값을 덮어쓰므로 같은 요청을 다시 보내도 결과가 같다. 송금 기록을 남긴 뒤에는 일수가 굳어 있어 조건부 갱신이 비고 409 다.
  .patch(
    "/:id/card-paid-on",
    editGuard,
    validate("param", refundIdParams),
    validate("json", refundCardPaidOnBody),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const { date } = c.req.valid("json");
      const { request, order } = await readLateTarget(db, id);
      if (
        !request.created_by_system ||
        lateCompensationRoute(order?.method ?? null) !== "card"
      ) {
        throw lateNotApplicable();
      }
      const { data, error } = await db
        .from("refund_requests")
        .update({ card_bill_paid_on: date })
        .eq("id", id)
        .eq("created_by_system", true)
        .is("late_compensation", null)
        .select("id, card_bill_paid_on")
        .maybeSingle();
      if (error) throw new Error("refund card_bill_paid_on update failed");
      if (!data) throw lateSent();
      return c.json(
        refundCardPaidOnSchema.parse(data) satisfies RefundCardPaidOn,
      );
    },
  )
  .all("/:id/card-paid-on", methodNotAllowed("PATCH"))
  // POST /:id/late-compensation { bank, account, holder }: 회사 계좌에서 지연배상금을 보냈다고 남긴다(REV-02#1.18).
  // 환불이 아니라 따로 보내는 돈이라 환불 요청, 토스 취소, 대장 줄을 만들지 않고 신청 행에만 한 번 쓴다.
  // 금액과 일수는 서버가 지금 다시 세고, 읽은 뒤 다른 요청이 먼저 썼으면 조건부 갱신이 비어 409 다.
  .post(
    "/:id/late-compensation",
    editGuard,
    idempotency(),
    validate("param", refundIdParams),
    validate("json", refundLateCompensationBody),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const adminId = c.var.userId as string;
      const { request, order } = await readLateTarget(db, id);
      if (!request.created_by_system || !order?.paid_at) {
        throw lateNotApplicable();
      }
      if (request.status !== "completed") {
        throw new ProblemError(
          409,
          "환급을 마친 신청에만 지연배상금을 남길 수 있습니다.",
          "REFUND_NOT_COMPLETED",
        );
      }
      if (request.late_compensation !== null) throw lateSent();
      const people = await db
        .from("profiles")
        .select("id, name, time_zone")
        .in("id", [request.user_id, adminId]);
      if (people.error) throw new Error("profiles read failed");
      const zone = people.data?.find(
        (profile) => profile.id === request.user_id,
      )?.time_zone;
      if (!zone) throw lateNotApplicable();
      const now = new Date();
      const late = lateCompensationAt(
        {
          method: order.method,
          paidAt: order.paid_at,
          completedAt: request.completed_at,
          cardPaidOn: request.card_bill_paid_on,
          zone,
          now,
        },
        request.amount,
      );
      if (!late) throw lateNotApplicable();
      if (late.lateDays === 0) {
        throw new ProblemError(
          409,
          "보낼 지연배상금이 없습니다.",
          "LATE_COMPENSATION_NONE",
        );
      }
      const record = {
        amount: late.amount,
        late_days: late.lateDays,
        counted_through: late.countedThrough,
        sent_at: now.toISOString(),
        ...body,
        by: adminId,
      };
      const { data, error } = await db
        .from("refund_requests")
        .update({ late_compensation: record })
        .eq("id", id)
        .eq("status", "completed")
        .eq("created_by_system", true)
        .is("late_compensation", null)
        .select("id")
        .maybeSingle();
      if (error) throw new Error("refund late_compensation update failed");
      if (!data) throw lateSent();
      return c.json({
        amount: record.amount,
        late_days: record.late_days,
        counted_through: record.counted_through,
        sent_at: record.sent_at,
        bank: record.bank,
        account_masked: maskAccount(record.account),
        holder: record.holder,
        by_name:
          people.data?.find((profile) => profile.id === adminId)?.name ?? null,
      } satisfies RefundLateCompensationSent);
    },
  )
  .all("/:id/late-compensation", methodNotAllowed("POST"))
  // POST /:id/transition { action, reason? }: 검토 시작, 승인, 반려(REV-02#5, #6).
  .post(
    "/:id/transition",
    editGuard,
    idempotency(),
    validate("param", refundIdParams),
    validate("json", refundTransitionBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { action, reason } = c.req.valid("json");
      const { data, error } = await userClient(c).rpc(
        "fn_admin_transition_refund",
        {
          p_refund_request_id: id,
          p_action: action,
          ...(reason === undefined ? {} : { p_reason: reason }),
        },
      );
      if (error) throwRpcError(error);
      return c.json(refundRowSchema.parse(data) satisfies RefundRow);
    },
  )
  .all("/:id/transition", methodNotAllowed("POST"))
  // POST /:id/cash: 현금 환급으로 등록한다(REV-01-2#7). 승인 건만 현금처리중으로 간다.
  .post(
    "/:id/cash",
    editGuard,
    idempotency(),
    validate("param", refundIdParams),
    validate("json", refundCashBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { amount, adjustReason, account } = c.req.valid("json");
      // 창에서 정한 금액을 먼저 남긴다. 현금 환급은 결제사에 보내는 금액이 아니라 p_card 가 false 다.
      if (amount !== undefined) {
        const { error: amountError } = await userClient(c).rpc(
          "fn_set_refund_amount",
          {
            p_refund_request_id: id,
            p_amount: amount,
            ...(adjustReason && { p_reason: adjustReason }),
            p_card: false,
          },
        );
        if (amountError) throw refundAmountProblem(amountError);
      }
      const { data, error } = await userClient(c).rpc("fn_start_cash_refund", {
        p_refund_request_id: id,
        p_refund_bank: account.bank,
        p_refund_account: account.account,
        p_refund_holder: account.holder,
      });
      // 창에서 연 신청이 그사이 처리할 수 없는 상태가 됐다(REV-01-2#9). 목록의 상태 바꾸기와 문구가 다르다.
      if (error?.code === "WC036")
        throw new ProblemError(409, ALREADY_HANDLED, "WC036");
      if (error) throwRpcError(error);
      return c.json(refundRowSchema.parse(data) satisfies RefundRow);
    },
  )
  .all("/:id/cash", methodNotAllowed("POST"))
  // POST /:id/cash-complete { transferProof }: 송금 증빙을 받고 현금 환급을 완료한다(REV-01-2#8).
  .post(
    "/:id/cash-complete",
    editGuard,
    idempotency(),
    validate("param", refundIdParams),
    validate("json", refundCashCompleteBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { data, error } = await userClient(c).rpc(
        "fn_complete_cash_refund",
        {
          p_refund_request_id: id,
          p_transfer_proof: c.req.valid("json").transferProof,
        },
      );
      if (error) throwRpcError(error);
      return c.json(refundRowSchema.parse(data) satisfies RefundRow);
    },
  )
  .all("/:id/cash-complete", methodNotAllowed("POST"));
