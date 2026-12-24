// 매출 목록과 매출 상세가 함께 쓰는 표기.

import { formatDateTimeDotted } from "@winning/core/time/format.js";

// REV-01#13.2 "2026. 09. 14." 모양에 시각을 붙인다(#13.8). 관리자 표기 "2026. 12. 10. 22:09".
export function formatPaidAt(paidAt: string, timeZone: string): string {
  return formatDateTimeDotted(paidAt, timeZone);
}

// REV-01#13.2 "[이용권] 학습진단". 상품 이름은 "[이용 형태] 서비스명" 모양이라(PRD-02#3) 머리말이 없는 이름에만 붙인다.
export function formatServiceName(itemName: string | null): string {
  if (!itemName) return "-";
  return itemName.startsWith("[") ? itemName : `[이용권] ${itemName}`;
}

export function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}
