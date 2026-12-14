// 위닝 마이페이지 쿠폰 칸 계약. GET /api/mypage/service-coupons 와 POST /api/mypage/service-coupons/claim.
// 받을 수 있는 서비스 제공 쿠폰(쿠폰과 학생마다 한 줄)과 받기(쿠폰 id 또는 코드)다(CPN-02#4).

import { z } from "zod";

export type MyServiceCoupon = z.output<typeof myServiceCoupon>;

export const myServiceCoupon = z.object({
  coupon_id: z.string(),
  title: z.string(),
  service_program_key: z.string(),
  service_sessions: z.number().nullable(),
  service_months: z.number().nullable(),
  valid_until: z.string().nullable(),
  // 승인된 자녀가 없는 학부모의 줄은 학생이 없다.
  student_id: z.string().nullable(),
  student_name: z.string().nullable(),
  claimed: z.boolean(),
});

export const myServiceCouponsResponse = z.object({
  items: z.array(myServiceCoupon),
});

export const claimServiceCouponBody = z
  .object({
    student_id: z.uuid(),
    coupon_id: z.uuid().optional(),
    code: z.string().trim().min(1).max(64).optional(),
  })
  .refine(
    (body) => (body.coupon_id === undefined) !== (body.code === undefined),
    {
      message: "쿠폰과 코드 중 하나만 보내 주세요.",
      path: ["code"],
    },
  );

// already_claimed 는 같은 요청을 다시 보낸 경우다(자원 키 멱등). 둘 다 200 이다.
export const claimServiceCouponResponse = z.object({
  status: z.enum(["claimed", "already_claimed"]),
});
