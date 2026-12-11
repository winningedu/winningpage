// 쿠폰 계약의 적용 범위와 적용 제외 상품 영역(CPN-02#7, #8).

import { z } from "zod";

/** 모든 상품, 특정 카테고리, 특정 상품. */
export const COUPON_SCOPE_TYPES = ["all", "category", "product"] as const;

export type CouponScopeType = (typeof COUPON_SCOPE_TYPES)[number];

interface ScopeSelection {
  scope_type?: CouponScopeType | undefined;
  scope_category_keys?: string[] | undefined;
  scope_product_ids?: string[] | undefined;
}

// 화면은 글만 쓴다. zod 는 refine 에 넘긴 객체의 message 키를 바꾸므로 글을 객체에서 읽지 않는다.
export const SCOPE_CATEGORY_MESSAGE = "카테고리를 하나 이상 고르세요.";
export const SCOPE_PRODUCT_MESSAGE = "상품을 하나 이상 고르세요.";

export const SCOPE_CATEGORY_ISSUE = {
  path: ["scope_category_keys"],
  message: SCOPE_CATEGORY_MESSAGE,
};

export const SCOPE_PRODUCT_ISSUE = {
  path: ["scope_product_ids"],
  message: SCOPE_PRODUCT_MESSAGE,
};

export const hasScopeCategories = (body: ScopeSelection) =>
  body.scope_type !== "category" || Boolean(body.scope_category_keys?.length);

export const hasScopeProducts = (body: ScopeSelection) =>
  body.scope_type !== "product" || Boolean(body.scope_product_ids?.length);

// 안 보낸 칸은 저장된 값을 건드리지 않는다. 새 행의 기본값은 DB 가 정한다.
export const couponScopeFields = {
  scope_type: z.enum(COUPON_SCOPE_TYPES).optional(),
  scope_category_keys: z.array(z.string().min(1)).optional(),
  scope_product_ids: z.array(z.uuid()).optional(),
  excluded_product_ids: z.array(z.uuid()).optional(),
};

export const couponScopeRow = {
  scope_type: z.enum(COUPON_SCOPE_TYPES),
  scope_category_keys: z.array(z.string()),
  scope_product_ids: z.array(z.string()),
  excluded_product_ids: z.array(z.string()),
};
