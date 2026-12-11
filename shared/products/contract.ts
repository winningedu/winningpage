// 상품 관리 API 계약. 서버(api/_routes/admin/products.ts)는 요청 스키마로 검증하고, 브라우저는 응답 스키마로 검증한다.

import { z } from "zod";
import { uuidId } from "../http/params.js";

/** 상품 관리 라우트의 도메인 problem code. 공통 코드는 shared/http/codes.ts 다. */
export const PRODUCT_ERROR = {
  PRODUCT_CATEGORY_DUPLICATE: "PRODUCT_CATEGORY_DUPLICATE",
  PRODUCT_KEY_CONFLICT: "PRODUCT_KEY_CONFLICT",
  PRODUCT_PROGRAM_UNKNOWN: "PRODUCT_PROGRAM_UNKNOWN",
} as const;

// ---------------------------------------------------------------------------
// 요청
// ---------------------------------------------------------------------------

// 앞뒤 공백을 걷고 빈 문자열은 null 로 바꾼다. null 도 받는다.
const optionalText = z
  .string()
  .trim()
  .max(500)
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

/** 카테고리 추가 본문. 이름은 한 번 정하면 관리자 화면에서 바꾸지 않는다. */
export const categoryCreateBody = z.object({
  name: z.string().trim().min(1).max(50),
  description: optionalText,
});

/** 카테고리 수정 본문. 설명만 바꾼다. */
export const categoryUpdateBody = z.object({ description: optionalText });

/** 경로 :key 가 카테고리 키(products.service_key 또는 product_categories.key)인 라우트. */
export const categoryKeyParams = z.object({ key: z.string().min(1) });

/** 경로 :id 가 상품 uuid 인 라우트. */
export const productIdParams = z.object({ id: uuidId });

// products.list_price, price 가 담기는 int4 상한이다.
const won = z.number().int().min(0).max(2_147_483_647);

const calendarDate = z.iso.date().nullable().default(null);

/**
 * 단일 상품 등록 본문. id 는 화면이 만드는 uuid 이고 다시 보내도 같은 상품이 되는 자원 키다.
 * 상태는 판매 중, 결제를 막고 보이기만 하는 값, 숨김 셋이다.
 * 노출 기간은 비워 두거나 시작 일자와 마감 일자를 함께 넣는다.
 */
export const productCreateBody = z
  .object({
    id: uuidId,
    category_key: z.string().min(1),
    name: z.string().trim().min(1).max(100),
    summary: optionalText,
    list_price: won,
    price: won,
    status: z.enum(["selling", "payment_closed", "hidden"]),
    is_recommended: z.boolean().default(false),
    display_starts_on: calendarDate,
    display_ends_on: calendarDate,
  })
  .refine((body) => body.price <= body.list_price, { path: ["price"] })
  .refine(
    (body) =>
      (body.display_starts_on === null) === (body.display_ends_on === null),
    { path: ["display_ends_on"] },
  )
  .refine(
    (body) =>
      body.display_starts_on === null ||
      body.display_ends_on === null ||
      body.display_starts_on <= body.display_ends_on,
    { path: ["display_ends_on"] },
  );

/** 상품 하나 수정 본문. 지금은 추천 배지만 바꾼다. */
export const productUpdateBody = z.object({ is_recommended: z.boolean() });

// ---------------------------------------------------------------------------
// 응답
// ---------------------------------------------------------------------------

export const productCategorySchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
});

export const adminProductSchema = z.object({
  id: z.string(),
  service_key: z.string(),
  service_name: z.string(),
  name: z.string(),
  list_price: z.number().int(),
  price: z.number().int(),
  is_recommended: z.boolean(),
  is_active: z.boolean(),
  is_orderable: z.boolean(),
  created_at: z.string(),
  // 묶음 상품(bundle_items 행이 있는 상품)이면 true.
  is_bundle: z.boolean(),
});

export const productListSchema = z.object({
  categories: z.array(productCategorySchema),
  items: z.array(adminProductSchema),
});
