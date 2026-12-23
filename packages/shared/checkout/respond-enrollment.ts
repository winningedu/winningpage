// 학부모의 결제 요청 응답 계약. POST /api/checkout/respond-enrollment 의 요청, 응답 스키마.
// approve=true 는 수락(선택한 쿠폰을 서버가 다시 검증해 확정)이고 approve=false 는 반려(사유 필수)다. 결제 화면(수락)과 결제 요청 확인 모달(반려)이 같이 쓴다.
// 응답은 RPC 가 돌려주는 행 목록 그대로다(한 행). 수락 뒤 결제 금액은 amount, 서버가 뺀 쿠폰은 skipped_coupon_ids 다.
// 오류 problem code 는 packages/shared/checkout/codes.ts 다.

import { z } from "zod";

export const respondEnrollmentBody = z.object({
  orderId: z.string().min(1),
  approve: z.boolean(),
  couponIds: z.array(z.string()).optional(),
  rejectReason: z.string().optional(),
});

export const respondEnrollmentResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      order_id: z.string(),
      status: z.string(),
      approval_status: z.string(),
      amount: z.number(),
      discount_amount: z.number(),
      applied_coupon_ids: z.array(z.string()),
      skipped_coupon_ids: z.array(z.string()),
    }),
  ),
});
