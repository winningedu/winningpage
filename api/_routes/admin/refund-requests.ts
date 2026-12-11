// /api/admin/refund-requests 아래 환불 신청 처리 라우트. 관리자 앱(api/_routes/admin/app.ts)이 .route("/refund-requests", refundRequests) 로 붙인다.
// 요청 검증과 응답 모양은 shared/refund/contract.ts 를 따른다. 글자 그대로인 /badge, /cash-pending 은 /:id 보다 먼저 등록한다.
// 상태 전이와 현금 환급 함수는 auth.uid() 로 is_admin() 과 처리자를 보므로 관리자 본인 토큰 클라이언트로 부른다.
// 함수가 행을 잠그고 출발 상태를 확인하는 조건부 갱신이라 같은 요청을 두 번 보내도 두 번 바뀌지 않는다(두 번째는 409 WC036).
// 카드 환불(토스 결제취소)은 api/_routes/complete-refund.ts 가 맡는다. 권한: 메뉴 refundRequests, GET 은 view, 쓰기는 edit.

import {
  REFUND_BADGE_STATUSES,
  type RefundBadge,
  type RefundCashPendingList,
  type RefundDetail,
  type RefundMemo,
  type RefundRow,
  refundCashCompleteBody,
  refundCashPendingListSchema,
  refundIdParams,
  refundMemoBody,
  refundMemoSchema,
  refundRowSchema,
  refundTransitionBody,
} from "#shared/refund/contract.js";
import { admin, userClient } from "../../_lib/hono/admin.js";
import { adminFactory } from "../../_lib/hono/factory.js";
import { idempotency } from "../../_lib/hono/idempotency.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

interface RpcProblem {
  status: 400 | 403 | 404 | 409;
  code: string;
  message: string;
}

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
  WC135: {
    status: 409,
    code: "WC135",
    message:
      "늦은 결제를 돌려주는 시스템 환불은 결제 금액 전액으로만 처리할 수 있습니다.",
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

export const refundRequests = adminFactory
  .createApp()
  // GET /badge: 메뉴 배지 건수(REV-01#2, 접수 또는 검토중).
  .get("/badge", viewGuard, async (c) => {
    const { count, error } = await c.var.supabaseAdmin
      .from("refund_requests")
      .select("id", { count: "exact", head: true })
      .in("status", [...REFUND_BADGE_STATUSES]);
    if (error) throw new Error("refund badge count failed");
    return c.json({ open: count ?? 0 } satisfies RefundBadge);
  })
  .all("/badge", methodNotAllowed("GET"))
  // GET /cash-pending: 현금 환불 완료 처리 대기 목록(REV-01-2#8). 대장 뷰의 현금처리중 건, 처리일이 이른 것부터.
  .get("/cash-pending", viewGuard, async (c) => {
    const { data, error } = await c.var.supabaseAdmin
      .from("admin_refund_ledger")
      .select(
        "id, source, student_name, program_name, refund_amount, processed_at",
      )
      .eq("status", "cash_pending")
      .order("processed_at", { ascending: true });
    if (error) throw new Error("cash pending read failed");
    // source 는 gen:types 를 다시 돌리기 전까지 생성 타입의 대장 뷰에 없어 zod 로 검증해 모양을 정한다.
    const rows = (data ?? []) as { id: number; source: string }[];
    // 대장 뷰에는 계좌 명의가 없어 원천 테이블에서 읽는다. 두 원천의 id 는 겹칠 수 있어 따로 읽는다.
    const parentNamedIds = async (
      table: "refund_requests" | "manual_refunds",
      source: string,
    ) => {
      const ids = rows
        .filter((row) => row.source === source)
        .map((row) => row.id);
      if (ids.length === 0) return new Set<number>();
      const named = await c.var.supabaseAdmin
        .from(table)
        .select("id, account_parent_named")
        .in("id", ids);
      if (named.error) throw new Error(`${table} read failed`);
      return new Set(
        (named.data ?? [])
          .filter((row) => row.account_parent_named)
          .map((row) => row.id),
      );
    };
    const [requestNamed, manualNamed] = await Promise.all([
      parentNamedIds("refund_requests", "request"),
      parentNamedIds("manual_refunds", "manual"),
    ]);
    return c.json(
      refundCashPendingListSchema.parse({
        items: rows.map((row) => ({
          ...row,
          account_parent_named: (row.source === "manual"
            ? manualNamed
            : requestNamed
          ).has(row.id),
        })),
      }) satisfies RefundCashPendingList,
    );
  })
  .all("/cash-pending", methodNotAllowed("GET"))
  // GET /:id: 환불 금액 계산 창과 환불 신청 상세가 쓰는 한 건. 결제자, 이용 학생 이름과 주문의 정상가, 할인, 판매가를 붙인다.
  .get("/:id", viewGuard, validate("param", refundIdParams), async (c) => {
    const db = c.var.supabaseAdmin;
    const { id } = c.req.valid("param");
    const { data: request, error } = await db
      .from("refund_requests")
      .select(
        "id, order_id, order_name, amount, reason, status, approval_status, reject_reason, created_at, user_id, student_profile_id, account_parent_named, created_by_system, card_cancel_refused_at, admin_memo",
      )
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error("refund_requests read failed");
    if (!request) throw notFound("환불 신청");

    const [order, names] = await Promise.all([
      db
        .from("orders")
        .select("list_amount, discount_amount, amount, paid_at")
        .eq("id", request.order_id)
        .maybeSingle(),
      db
        .from("profiles")
        .select("id, name, phone")
        .in("id", [request.user_id, request.student_profile_id]),
    ]);
    if (order.error) throw new Error("orders read failed");
    if (names.error) throw new Error("profiles read failed");
    const nameOf = (profileId: string) =>
      names.data?.find((profile) => profile.id === profileId)?.name ?? null;

    const {
      user_id,
      student_profile_id,
      created_by_system,
      card_cancel_refused_at,
      ...rest
    } = request;
    return c.json({
      ...rest,
      payer_name: nameOf(user_id),
      student_name: nameOf(student_profile_id),
      // 결제한 학생에게 전화로 계좌를 확인하는 학부모 명의 신청에만 휴대폰을 내려준다.
      payer_phone: request.account_parent_named
        ? (names.data?.find((profile) => profile.id === user_id)?.phone ?? null)
        : null,
      // 시스템이 만든 늦은 승인 환불은 결제수단과 상관없이 토스가 취소 불가라고 답하기 전까지 토스 취소로만 돌려준다.
      // 학부모 명의 계좌로 받는 건은 현금 환급만이라 아니다(fn_start_cash_refund WC132 와 같은 판정).
      card_only:
        created_by_system === true &&
        card_cancel_refused_at === null &&
        !request.account_parent_named,
      order: order.data ?? null,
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
    async (c) => {
      const { id } = c.req.valid("param");
      const { data, error } = await userClient(c).rpc("fn_start_cash_refund", {
        p_refund_request_id: id,
      });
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
