import type { RefundDetail } from "@winning/shared/refund/contract.js";

type PassUsage = RefundDetail["pass_usage"];

// "취소 상품"의 "사용 횟수"와 "유효기간" 값(REV-01-2#2, 예: "3회/20회", "1개월"). 값이 없는 칸은 비운다.
export function usedText(usage: PassUsage | undefined) {
  if (!usage || usage.total === null) return "";
  return `${usage.used}회/${usage.total}회`;
}

export function validityText(usage: PassUsage | undefined) {
  if (!usage) return "";
  if (usage.months !== null) return `${usage.months}개월`;
  return usage.days === null ? "" : `${usage.days}일`;
}
