// 학부모 결제 요청(결제 대기 주문) 목록 계약. GET /api/mypage/pending-orders 의 응답 스키마.
// 자녀가 보낸 결제 요청(주문 상태 pending, 승인 상태 requested 또는 approved)을 최신순으로 담는다. 칸은 결제 요청 목록과 확인 모달이 읽는 것만 싣는다.

import { z } from "zod";
import { couponRedemption, orderItem } from "./orders.js";

export type MyPendingOrder = z.output<typeof myPendingOrder>;

export const myPendingOrder = z.object({
  id: z.string(),
  order_name: z.string().nullable(),
  amount: z.number(),
  status: z.string(),
  approval_status: z.string(),
  approval_method: z.string(),
  student_profile_id: z.string(),
  created_at: z.string(),
  order_items: z.array(orderItem),
  list_amount: z.number(),
  discount_amount: z.number(),
  coupon_redemptions: z.array(couponRedemption),
});

export const pendingOrdersResponse = z.looseObject({
  items: z.array(myPendingOrder),
});
