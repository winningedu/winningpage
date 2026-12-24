// 결제 대기 주문 건수 계약. GET /api/mypage/pending-order-count 의 응답 스키마.
// 학부모가 받은 결제 요청(주문 상태 pending, 승인 상태 requested 또는 approved)의 건수다. 마이페이지 탭 배지가 쓴다.

import { z } from "zod";

export const pendingOrderCountResponse = z.looseObject({
  count: z.number(),
});
