// 결제 화면 쿠폰 목록 계약. GET /api/checkout/usable-coupons?orderId=&subtotal=&studentProfileId= 의 요청, 응답 스키마. orderId 는 주문이 아직 없을 때(학부모 직접 결제)는 없다.
// fn_usable_coupons 가 돌려주는 행 중 화면이 쓰는 칸만 싣는다(쿠폰 코드는 돌려주지 않는다). discount_amount 는 그 주문 금액(subtotal)에 맞춰
// fn_coupon_discount 가 구한 할인액이라 비율 할인 쿠폰도 승인(fn_respond_enrollment) 때 청구할 할인과 같다. 중복 사용 여부(stackable)는 RPC 반환에 없어
// 활성 쿠폰 카탈로그에서 읽어 id 별로 따로 싣는다. 카탈로그를 못 읽으면 stackable 은 빈 객체다.

import { z } from "zod";

export const checkoutCouponRow = z.looseObject({
  id: z.string(),
  title: z.string(),
  discount_amount: z.number(),
  min_amount: z.number().nullable(),
  valid_until: z.string().nullable(),
  is_active: z.boolean(),
  eligible: z.boolean(),
  reason: z.string().nullable(),
  owner_is_student: z.boolean().nullable(),
});

export const usableCouponsQuery = z.object({
  orderId: z.string().min(1).optional(),
  subtotal: z.coerce.number().int().nonnegative(),
  studentProfileId: z.string().min(1).optional(),
});

export const usableCouponsResponse = z.looseObject({
  items: z.array(checkoutCouponRow),
  stackable: z.record(z.string(), z.boolean()),
});
