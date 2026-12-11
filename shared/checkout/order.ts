// 결제 요청 주문 조회 계약. GET /api/checkout/order?orderId= 의 요청, 응답 스키마.
// 결제 화면이 쓰는 칸만 싣는다. order_items.id 는 bigint PK 라 숫자다. 상품 목록은 주문의 진입 가능 여부와 무관하게 함께 준다.

import { z } from "zod";

export const checkoutOrderQuery = z.object({ orderId: z.string().min(1) });

export const checkoutOrderResponse = z.looseObject({
  order: z.looseObject({
    id: z.string(),
    status: z.string(),
    approval_status: z.string(),
    approval_method: z.string(),
    order_name: z.string().nullable(),
    list_amount: z.number(),
    discount_amount: z.number(),
    amount: z.number(),
    student_profile_id: z.string().nullable(),
    requested_at: z.string(),
    responded_at: z.string().nullable(),
  }),
  items: z.array(
    z.looseObject({
      id: z.number(),
      name: z.string(),
      list_price: z.number(),
      price: z.number(),
      quantity: z.number(),
      product_id: z.string().nullable(),
      service_key: z.string().nullable(),
    }),
  ),
  // 취소되지 않은 쿠폰 사용 내역의 할인액 합. order.discount_amount 는 승인 뒤 상품 할인 + 쿠폰 할인이다.
  coupon_discount_amount: z.number(),
});
