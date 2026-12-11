// 매출 목록과 매출 상세가 함께 쓰는 표기.

import { formatDateTime } from "#core/time/format.js";

// REV-01#13.2 "2026. 09. 14" 모양에 시각을 붙인다(#13.8).
export function formatPaidAt(paidAt: string, timeZone: string): string {
  return formatDateTime(paidAt, timeZone).replaceAll("-", ". ");
}

export function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}
