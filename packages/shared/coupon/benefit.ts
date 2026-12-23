// 쿠폰 계약의 혜택 영역(CPN-02#4, #5).

import { z } from "zod";

/** 혜택 종류. amount = 금액 할인(discount_amount), rate = 비율 할인(discount_rate, max_discount_amount). */
export const COUPON_DISCOUNT_TYPES = ["amount", "rate"] as const;

export const couponBenefitFields = {
  // 종류별로 쓰지 않는 칸은 null 이다. 범위와 짝은 DB CHECK(coupons_discount_size_check)가 정한다.
  discount_type: z.enum(COUPON_DISCOUNT_TYPES),
  discount_amount: z.int().nullable(),
  discount_rate: z.int().nullable(),
  max_discount_amount: z.int().nullable(),
  min_amount: z.int(),
  // 모든 쿠폰은 단독으로만 사용한다(CPN-02#6). 응답 행은 저장돼 있던 값을 그대로 읽는다.
  stackable: z.literal(false),
};

export const couponBenefitRow = {
  discount_type: z.enum(COUPON_DISCOUNT_TYPES),
  discount_amount: z.number().nullable(),
  discount_rate: z.number().nullable(),
  max_discount_amount: z.number().nullable(),
  min_amount: z.number(),
  stackable: z.boolean(),
};
