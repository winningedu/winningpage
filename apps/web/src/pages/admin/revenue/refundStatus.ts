// 환불 신청 상태의 화면 라벨, 상태별 처리 버튼, 환불 금액 계산 창의 금액과 제출 검증.
// 상태 값은 packages/shared/refund/contract.ts 의 refundStatusSchema(DB CHECK)와 같다. 라벨은 기획(REV-02#3, REV-04#5)을 따른다.

import type { RefundDetail } from "@winning/shared/refund/contract.js";

export type RefundAction = "start_review" | "approve" | "reject" | "process";

export type RefundMethod = "card" | "cash";

interface StatusOption {
  value: string;
  label: string;
}

interface PaymentLines {
  listPrice: number | null;
  discount: number | null;
  salePrice: number;
}

interface BadgeStyle {
  variant: "outline" | "destructive";
  className: string;
}

interface RefundLimit {
  amount: number;
  byProvider: boolean;
}

interface RefundSubmit {
  method: RefundMethod | null;
  amount: number;
}

export const METHOD_LABEL: Record<RefundMethod, string> = {
  card: "카드 환불 (토스페이먼츠 연동)",
  cash: "현금 환급 (수기 송금)",
};

export const REFUND_STATUS_OPTIONS: StatusOption[] = [
  { value: "requested", label: "접수" },
  { value: "reviewing", label: "검토중" },
  { value: "approved", label: "승인" },
  { value: "rejected", label: "반려" },
  { value: "cash_pending", label: "현금처리중" },
  { value: "completed", label: "환불완료" },
  // 이전 화면이 쓰던 값. 새 흐름은 만들지 않지만 남아 있는 행을 읽게 둔다.
  { value: "processing", label: "처리중" },
];

export const LEDGER_STATUS_OPTIONS: StatusOption[] = [
  { value: "completed", label: "처리완료" },
  { value: "cash_pending", label: "현금처리중" },
  { value: "corrected", label: "정정" },
];

/** 상태 칸 Badge 의 variant 와 배경 토큰(P6). 표에 없는 값은 배경 없는 outline 이다. */
export function refundStatusBadge(status: string): BadgeStyle {
  if (status === "rejected") return { variant: "destructive", className: "" };
  if (status === "completed" || status === "approved") {
    return {
      variant: "outline",
      className: "bg-surface-success text-foreground",
    };
  }
  if (["reviewing", "processing", "cash_pending"].includes(status)) {
    return {
      variant: "outline",
      className: "bg-surface-warning text-foreground",
    };
  }
  if (status === "requested") {
    return { variant: "outline", className: "bg-surface-info text-foreground" };
  }
  return { variant: "outline", className: "" };
}

/** 환불 신청 목록 줄의 처리 버튼(REV-02#5). 접수는 검토 시작, 검토중은 승인과 반려, 승인과 현금처리중은 환불처리. */
export function refundActions(status: string): RefundAction[] {
  if (status === "requested") return ["start_review"];
  if (status === "reviewing") return ["approve", "reject"];
  if (["approved", "processing", "cash_pending"].includes(status)) {
    return ["process"];
  }
  return [];
}

/**
 * 학생이 결제한 주문의 7일 안 청약철회 신청이 학부모 승인을 기다리는 접수 줄(REV-02#5). 이 줄은 학부모 승인 없이도 반려할 수 있다.
 * 서버(fn_admin_transition_refund)가 같은 조건을 다시 본다. student_paid 는 신청 목록 뷰(admin_refund_request_entries)가 싣는다.
 */
export function awaitsParentApproval(row: Record<string, unknown>): boolean {
  return (
    row.status === "requested" &&
    row.approval_status === "requested" &&
    row.requested_by === row.student_profile_id &&
    row.within_withdrawal === true &&
    row.student_paid === true
  );
}

/**
 * 학부모 명의 계좌로 받는 승인 줄(REV-02#1). 계좌 확인 통화가 안 되면 송금하지 않고 반려한다.
 * 서버(fn_admin_transition_refund)가 같은 조건을 다시 본다.
 */
export function awaitsAccountCall(row: Record<string, unknown>): boolean {
  return row.status === "approved" && row.account_parent_named === true;
}

/** 환불완료, 반려, 취소(학부모 반려)로 닫힌 신청. 관리자 메모를 고치지 않는다(REV-02-1#2, 서버가 같은 조건으로 막는다). */
export function isRefundClosed({
  status,
  approval_status,
}: Pick<RefundDetail, "status" | "approval_status">): boolean {
  return (
    status === "completed" ||
    status === "rejected" ||
    approval_status === "rejected"
  );
}

/** 환불 처리 대장 줄의 버튼(REV-04#5). 현금처리중 줄에만 완료 처리가 있다. */
export function ledgerActions(status: string): "complete_cash"[] {
  return status === "cash_pending" ? ["complete_cash"] : [];
}

/** 결제 정보 줄(REV-01-2#3). 값이 없는 칸은 지어내지 않고 비운다. */
export function paymentLines(
  order: NonNullable<RefundDetail["order"]>,
): PaymentLines {
  return {
    listPrice: order.list_amount,
    discount: order.discount_amount,
    salePrice: order.amount,
  };
}

export function formatWon(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

/**
 * 최대 환불 금액(REV-01-2#4, #5). 카드 환불은 결제사에서 더 취소할 수 있는 금액도 넘지 못하고, 그 상한 때문에 낮아졌는지를 같이 알린다.
 */
export function refundLimit(
  detail: Pick<RefundDetail, "max_refund" | "provider_balance">,
  method: RefundMethod | null,
): RefundLimit {
  const { max_refund: max, provider_balance: balance } = detail;
  return method === "card" && balance !== null && balance < max
    ? { amount: balance, byProvider: true }
    : { amount: max, byProvider: false };
}

/** 기준 환불액을 상한까지 줄였을 때 "최종 환불 금액" 칸 아래에 보이는 안내(REV-01-2#4). 줄이지 않았으면 null. */
export function refundLimitNotice(
  detail: Pick<RefundDetail, "amount" | "max_refund" | "order">,
  limit: RefundLimit,
): string | null {
  if (detail.amount <= limit.amount) return null;
  if (limit.byProvider) {
    return `결제사에서 취소할 수 있는 금액 ${formatWon(limit.amount)}으로 맞췄습니다.`;
  }
  // 이미 환불한 금액은 주문의 낸 금액에서 구한다. 주문을 못 읽었으면 지어내지 않는다.
  if (!detail.order) return null;
  const refunded = detail.order.amount - detail.max_refund;
  const max = formatWon(limit.amount);
  return `환불 금액이 최대 환불 금액 ${max}(낸 금액에서 이미 환불한 ${formatWon(refunded)}을 뺀 값)을 넘어 ${max}으로 맞췄습니다.`;
}

/** 승인 버튼 글자(REV-01-2#9). 금액은 최종 환불 금액이다. */
export function approveButtonLabel(amount: number): string {
  return `${formatWon(amount)} 환불 승인하기`;
}

/** 제출 전 검증(REV-01-2#7). 통과하면 null. */
export function validateRefundSubmit({
  method,
  amount,
}: RefundSubmit): string | null {
  if (!method) return "환불 방법을 선택해주세요.";
  if (!Number.isFinite(amount) || amount < 0)
    return "환불 금액을 확인해주세요.";
  return null;
}
