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
  display_ends_on: z.string().nullable(),
  addon_only: z.boolean(),
});

export const productsResponse = z.object({
  items: z.array(productsItem),
});

// 브라우저가 서버 행을 서비스별로 묶은 화면 모델이다(응답 모양이 아니다). 결제 화면까지 여러 곳이 같은 모양을 쓴다.
export const serviceProduct = z.object({
  id: z.string(),
  name: z.string(),
  listPrice: z.number().nullish(),
  price: z.number().nullish(),
  badge: z.string().nullish(),
  recommended: z.boolean(),
  isOrderable: z.boolean(),
  tenantId: z.string().nullish(),
  saleEndsAt: z.string().nullish(),
  displayEndsOn: z.string().nullish(),
});

export const addonProduct = serviceProduct.extend({
  serviceKey: z.string(),
  serviceName: z.string(),
});

export const serviceGroup = z.object({
  key: z.string(),
  name: z.string(),
  desc: z.string(),
  order: z.number(),
  products: z.array(serviceProduct),
});
