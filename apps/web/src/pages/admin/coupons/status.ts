// 쿠폰 상태 넷(CPN-01#8). 저장하는 값은 임시저장 여부와 종료 시각이고, 대기와 진행 중은 사용기간에서 구한다.

import type { CouponRow } from "@/pages/admin/coupons/api";

export type CouponStatus = "draft" | "scheduled" | "active" | "ended";

/**
 * today 는 관리자의 시간대로 본 오늘(YYYY-MM-DD)이다. 사용기간도 같은 모양의 달력 날짜라 글자 비교가 날짜 비교다.
 * 판매를 끈 쿠폰(is_active=false)은 고객이 쓸 수 없는, 관리자가 끝낸 쿠폰이라 종료다.
 */
export function couponStatus(row: CouponRow, today: string): CouponStatus {
  if (row.is_draft) return "draft";
  if (row.ended_at !== null || !row.is_active) return "ended";
  if (row.valid_until !== null && row.valid_until < today) return "ended";
  if (row.valid_from !== null && row.valid_from > today) return "scheduled";
  return "active";
}
