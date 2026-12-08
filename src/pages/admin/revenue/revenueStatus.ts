// 매출 상세 줄의 상태 말(REV-01#12). 일부 환불은 상태를 새로 만들지 않고 결제완료에 덧붙인다.
// 수동처리가 열려 있으면(최대 환불 금액이 남아 있으면) 환불완료가 아니다(REV-01#17이 먼저다).
// 한 번에 가려지지 않는 말은 여기 없다: 환불대기(열린 신청 여부를 뷰가 싣지 않는다), 결제대기와 정산 상태 대응(남은 질문).

import type { RevenueRow } from "./api";

type StatusInput = Pick<
  RevenueRow,
  "paid_amount" | "refunded_amount" | "manual_refund_available"
>;

interface StatusWord {
  label: "결제완료" | "환불완료";
  partial: boolean;
}

export function revenueStatusWord(row: StatusInput): StatusWord {
  const refunded = row.refunded_amount ?? 0;
  const fullyRefunded = refunded >= (row.paid_amount ?? 0) && refunded > 0;
  if (fullyRefunded && !row.manual_refund_available) {
    return { label: "환불완료", partial: false };
  }
  return { label: "결제완료", partial: refunded > 0 };
}
