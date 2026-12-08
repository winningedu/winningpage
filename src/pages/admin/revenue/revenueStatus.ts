// 매출 상세 줄의 상태 말(REV-01#12). 일부 환불은 상태를 새로 만들지 않고 결제완료에 덧붙인다.
// 값은 모두 주문 단위다(뷰 admin_revenue_items). 열린 신청이 있으면 앞서 일부 환불했더라도 환불대기다.
// 신청 없이 수동처리 현금 환급만 진행 중(현금처리중)이면 환불로 세지 않아 결제완료에 머문다.
// 말로 가려지지 않는 것은 여기 없다: 결제대기와 정산 상태 대응(남은 질문), 학부모 승인을 기다리는 신청의 승인하기(남은 질문).

import type { RevenueRow } from "./api";

type StatusInput = Pick<
  RevenueRow,
  | "order_refunded_amount"
  | "has_open_request"
  | "has_ledger_row"
  | "has_cash_pending"
  | "has_live_pass"
  | "all_passes_revoked"
  | "max_refund_amount"
>;

interface StatusWord {
  label: "결제완료" | "환불대기" | "환불완료";
  partial: boolean;
}

export function revenueStatusWord(row: StatusInput): StatusWord {
  if (row.has_open_request) return { label: "환불대기", partial: false };
  const noPassLeft =
    !row.has_live_pass &&
    row.max_refund_amount === 0 &&
    row.has_ledger_row &&
    !row.has_cash_pending;
  if (row.all_passes_revoked || noPassLeft) {
    return { label: "환불완료", partial: false };
  }
  return { label: "결제완료", partial: row.order_refunded_amount > 0 };
}
