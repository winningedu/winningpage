// 학부모의 상품 변경 결제 요청 계약. POST /api/checkout/parent-create-enrollment 의 요청, 응답 스키마.
// 학부모가 학생이 신청한 것과 다른 상품을 골랐을 때 원 주문을 대체하는 새 주문을 만든다(서버가 즉시 승인 확정, 쿠폰 없음).
// 응답은 RPC 가 돌려주는 행 목록 그대로다(한 행). 오류 problem code 는 packages/shared/checkout/codes.ts 다.

import { z } from "zod";

export const parentCreateEnrollmentBody = z.object({
  originalOrderId: z.string().min(1),
  productIds: z.array(z.string().min(1)),
});

export const parentCreateEnrollmentResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      order_id: z.string(),
      amount: z.number(),
      discount_amount: z.number(),
    }),
  ),
});
