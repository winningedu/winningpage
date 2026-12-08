// 번들 구성 내역 계약. GET /api/mypage/bundle-items 의 요청 쿼리와 응답 스키마.
// 상품 번호(쉼표로 이은 목록)마다 번들을 이루는 서비스(program_key)와 기간, 회차를 돌려준다. 번들이 아닌 상품은 행이 없다.

import { z } from "zod";

export const bundleItemsQuery = z.object({
  product_ids: z
    .string()
    .min(1)
    .transform((value) => value.split(",")),
});

export const bundleItemsResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      product_id: z.string(),
      program_key: z.string(),
      duration_months: z.number().nullable(),
      session_quota: z.number().nullable(),
    }),
  ),
});
