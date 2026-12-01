// GET /api/site/products?serviceKey=... : 활성 상품 목록(products). 서비스별 묶음은 브라우저가 만든다.
// 로그인 없이 읽는다.

import { z } from "zod";

export const productsQuery = z.object({
  serviceKey: z.string().min(1).optional(),
});

export const productsItem = z.looseObject({
  id: z.string(),
  service_key: z.string(),
  service_name: z.string(),
  service_desc: z.string().nullable(),
  service_sort_order: z.number(),
  sort_order: z.number(),
  name: z.string(),
  list_price: z.number(),
  price: z.number(),
  badge: z.string().nullable(),
  is_recommended: z.boolean(),
  is_active: z.boolean(),
  is_orderable: z.boolean(),
  tenant_id: z.string().nullable(),
  sale_ends_at: z.string().nullable(),
  addon_only: z.boolean(),
});

export const productsResponse = z.object({
  items: z.array(productsItem),
});
