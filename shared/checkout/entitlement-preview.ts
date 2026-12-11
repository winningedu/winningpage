// 결제 전 이용기간 미리보기 계약. GET /api/checkout/entitlement-preview?orderId=&productIds=
// productIds 는 쉼표로 이은 상품 id 이고, 학부모가 주문의 상품을 바꿔 고른 때만 보낸다.

import { z } from "zod";

export const entitlementPreviewQuery = z.object({
  orderId: z.string().min(1),
  productIds: z
    .string()
    .transform((value) => value.split(","))
    .pipe(z.array(z.uuid()))
    .optional(),
});

/** 지금 결제하면 받는 서비스마다의 이름과 만료 시각. expiresAt 은 배타 상한이다. 끝나는 날이 없는 이용 권한은 싣지 않는다. */
export const entitlementPreviewResponse = z.looseObject({
  items: z.array(z.object({ name: z.string(), expiresAt: z.string() })),
});
