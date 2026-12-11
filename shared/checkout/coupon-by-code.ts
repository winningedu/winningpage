// 결제 화면 쿠폰 코드 조회 계약. POST /api/checkout/coupon-by-code 의 요청, 응답 스키마.
// 코드가 주소와 로그에 남지 않게 본문으로 받는다. 읽기만 하므로 Idempotency-Key 는 받지 않는다. 행 모양은 쿠폰 목록과 같다.

import { z } from "zod";
import { checkoutCouponRow } from "#shared/checkout/usable-coupons.js";

export const couponByCodeBody = z.object({
  orderId: z.string().min(1),
  code: z.string().min(1),
  subtotal: z.number().int().nonnegative(),
  studentProfileId: z.string().min(1).optional(),
});

export const couponByCodeResponse = z.looseObject({
  items: z.array(checkoutCouponRow),
});
