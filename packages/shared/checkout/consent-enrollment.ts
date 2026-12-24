// 학부모의 결제 동의 계약. POST /api/checkout/consent-enrollment 의 요청, 응답 스키마.
// 학부모가 학생의 결제 요청에 결제 없이 "동의"만 한다(callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가)). 쿠폰은 붙이지 않고 상품도 바꾸지 못한다.
// 응답은 RPC 가 돌려주는 행 목록 그대로다(한 행). 오류 problem code 는 packages/shared/checkout/codes.ts 다.

import { z } from "zod";

export const consentEnrollmentBody = z.object({
  orderId: z.string().min(1),
});

export const consentEnrollmentResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      order_id: z.string(),
      status: z.string(),
      approval_status: z.string(),
      approval_method: z.string(),
      amount: z.number(),
      consented_at: z.string(),
    }),
  ),
});
