// 구매한 상품 slug 계약. GET /api/checkout/purchased-products 의 응답 스키마.
// 본인이 결제를 마쳤거나(paid) 입금 대기 중(waiting_deposit)인 주문의 상품 slug 를 한 줄로 편 목록이다. 같은 slug 가 여러 번 나올 수 있다.

import { z } from "zod";

export const purchasedProductsResponse = z.looseObject({
  items: z.array(z.looseObject({ product_slug: z.string().nullable() })),
});
