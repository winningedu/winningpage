// 쿠폰 관리 API 계약. 서버(api/_routes/admin/coupons.ts)는 요청 스키마로 검증하고, 브라우저(src/pages/admin/coupons/api.ts)는 응답 스키마로 검증한다.

import { z } from "zod";
import {
  couponBenefitFields,
  couponBenefitRow,
} from "#shared/coupon/benefit.js";
import {
  CODE_SHAPE_ISSUE,
  checkOrgCodes,
  couponCodeFields,
  couponCodeRow,
  hasRandomQuantity,
  isRandomCodeOnly,
  RANDOM_QUANTITY_ISSUE,
} from "#shared/coupon/code.js";
import { couponIssueFields, couponIssueRow } from "#shared/coupon/issue.js";
import {
  couponScopeFields,
  couponScopeRow,
  hasScopeCategories,
  hasScopeProducts,
  SCOPE_CATEGORY_ISSUE,
  SCOPE_PRODUCT_ISSUE,
} from "#shared/coupon/scope.js";
import {
  checkServiceBenefit,
  couponServiceFields,
  couponServiceRow,
} from "#shared/coupon/service.js";
import {
  couponTargetFields,
  couponTargetRow,
  isTargetValid,
  isTenantAllowed,
  TARGET_ISSUE,
  TENANT_ISSUE,
} from "#shared/coupon/target.js";
import { positiveIntId, uuidId } from "#shared/http/params.js";

export { COUPON_DISCOUNT_TYPES } from "#shared/coupon/benefit.js";
export type { CouponScopeType } from "#shared/coupon/scope.js";
export { COUPON_SCOPE_TYPES } from "#shared/coupon/scope.js";
export {
  COUPON_GRANT_TYPES,
  COUPON_TARGET_TYPES,
} from "#shared/coupon/target.js";

export type CouponErrorCode = (typeof COUPON_ERROR)[keyof typeof COUPON_ERROR];

/** 브라우저가 보내는 모양. */
export type CouponSaveInput = z.input<typeof couponSaveBody>;
/** 서버가 저장하는 모양(컬럼 값만). */
export type CouponSaveValues = z.output<typeof couponSaveBody>;
export type GrantInput = z.input<typeof grantBody>;
export type ReasonInput = z.input<typeof reasonBody>;
export type CouponScopeOptions = z.infer<typeof couponScopeOptionsSchema>;
export type CouponRow = z.infer<typeof couponSchema>;
export type CouponDetail = z.infer<typeof couponDetailSchema>;
export type CouponList = z.infer<typeof couponListSchema>;
export type RedemptionRow = z.infer<typeof redemptionSchema>;
export type RedemptionList = z.infer<typeof redemptionListSchema>;
export type GrantRow = z.infer<typeof grantSchema>;
export type CouponCode = z.infer<typeof couponCodeSchema>;
export type CouponCodeList = z.infer<typeof couponCodeListSchema>;
export type GrantList = z.infer<typeof grantListSchema>;
export type UserSearch = z.infer<typeof userSearchSchema>;
export type FoundUser = UserSearch["items"][number];
export type GroupSearch = z.infer<typeof groupSearchSchema>;
export type FoundGroup = GroupSearch["items"][number];
export type GrantResult = z.infer<typeof grantResultSchema>;
export type RedemptionResult = z.infer<typeof redemptionResultSchema>;

// 서버가 한 번에 읽는 행 수. 화면 문구("최근 200건")도 이 값을 따른다.
/** 목록 화면의 사용 통계와 발급 여부를 읽는 행 한도. 넘으면 redemptionStats.truncated 다. */
export const COUPON_SCAN_LIMIT = 10000;
/** 쿠폰 하나의 사용 이력, 발급 이력을 최근 순으로 읽는 행 수. */
export const COUPON_HISTORY_LIMIT = 200;
/** 발급 대상 사용자 검색 결과 수. */
export const COUPON_USER_SEARCH_LIMIT = 20;
export const COUPON_USER_SEARCH_MAX_LENGTH = 100;

/** 쿠폰 라우트의 도메인 problem code. 공통 코드는 shared/http/codes.ts 다. */
export const COUPON_ERROR = {
  COUPON_DUPLICATE: "COUPON_DUPLICATE",
  COUPON_CAP_MISMATCH: "COUPON_CAP_MISMATCH",
  COUPON_CHECK_FAILED: "COUPON_CHECK_FAILED",
  COUPON_NOT_GRANTABLE: "COUPON_NOT_GRANTABLE",
  COUPON_ALREADY_REDEEMED: "COUPON_ALREADY_REDEEMED",
  PROFILE_NOT_FOUND: "PROFILE_NOT_FOUND",
  GRANT_ALREADY_REVOKED: "GRANT_ALREADY_REVOKED",
  REDEMPTION_ALREADY_VOIDED: "REDEMPTION_ALREADY_VOIDED",
  COUPON_DRAFT: "COUPON_DRAFT",
  COUPON_ENDED: "COUPON_ENDED",
  COUPON_NOT_DRAFT: "COUPON_NOT_DRAFT",
  COUPON_TARGET_NOT_FOUND: "COUPON_TARGET_NOT_FOUND",
} as const;

// ---------------------------------------------------------------------------
// 요청
// ---------------------------------------------------------------------------

/** 경로 :id 가 쿠폰 uuid 인 라우트. */
export const couponIdParams = z.object({ id: uuidId });
/** 경로 :id 가 발급, 사용 이력의 정수 id 인 라우트. */
export const rowIdParams = z.object({ id: positiveIntId });

const couponFields = {
  slug: z.string().trim().min(1),
  code: z.string().trim().min(1).nullable(),
  title: z.string().trim().min(1),
  ...couponCodeFields,
  ...couponBenefitFields,
  ...couponTargetFields,
  ...couponScopeFields,
  ...couponIssueFields,
  ...couponServiceFields,
};

/**
 * 등록(POST)과 수정(PATCH) 본문. 범위 규칙은 두지 않는다: DB CHECK 가 업무 규칙이고 위반은 서버가 422 로 바꾼다.
 * coupons 의 나머지 컬럼(id, created_at, org_code, ended_at, registered_at)은 행 스냅샷을 그대로 보내도 조용히 버린다. 그 밖의 키는 strict 가 400 으로 막는다.
 * 종료 시각은 POST /:id/end 만 쓴다.
 */
export const couponSaveBody = z
  .strictObject({
    ...couponFields,
    id: z.unknown().optional(),
    created_at: z.unknown().optional(),
    org_code: z.unknown().optional(),
    ended_at: z.unknown().optional(),
    registered_at: z.unknown().optional(),
  })
  .refine(isTenantAllowed, TENANT_ISSUE)
  .refine(hasScopeCategories, SCOPE_CATEGORY_ISSUE)
  .refine(hasScopeProducts, SCOPE_PRODUCT_ISSUE)
  .refine(isTargetValid, TARGET_ISSUE)
  .refine(isRandomCodeOnly, CODE_SHAPE_ISSUE)
  .refine(hasRandomQuantity, RANDOM_QUANTITY_ISSUE)
  .superRefine(checkOrgCodes)
  .superRefine(checkServiceBenefit)
  .transform(
    ({
      id: _id,
      created_at: _createdAt,
      org_code: _orgCode,
      ended_at: _endedAt,
      registered_at: _registeredAt,
      ...rest
    }) => rest,
  );

export const grantBody = z.object({ userId: z.uuid() });

/** 발급 회수, 사용 이력 무효화 본문. 사유가 없으면 키를 뺀다. */
export const reasonBody = z.object({ reason: z.string().optional() });

export const userSearchQuery = z.object({
  q: z.string().min(1).max(COUPON_USER_SEARCH_MAX_LENGTH),
});

// ---------------------------------------------------------------------------
// 응답
// ---------------------------------------------------------------------------

// 쓰는 컬럼만 명시하고 나머지는 통과시킨다.
export const couponSchema = z.looseObject({
  id: z.string(),
  slug: z.string(),
  code: z.string().nullable(),
  title: z.string(),
  ...couponCodeRow,
  ...couponBenefitRow,
  ...couponTargetRow,
  ...couponScopeRow,
  ...couponIssueRow,
  ...couponServiceRow,
  created_at: z.string().optional(),
});

export const couponListSchema = z.object({
  items: z.array(couponSchema),
  // 아래 셋은 부가 조회라 서버에서 실패하면 null 이다. 화면은 그 부분만 비운다.
  redemptionStats: z
    .object({
      byCoupon: z.record(
        z.string(),
        z.object({ active: z.number(), total: z.number() }),
      ),
      truncated: z.boolean(),
    })
    .nullable(),
  grantedCouponIds: z.array(z.string()).nullable(),
  tenants: z.array(z.object({ id: z.string(), name: z.string() })).nullable(),
});

export const couponKeys = {
  all: ["admin", "coupons"] as const,
  list: () => [...couponKeys.all, "list"] as const,
  detail: (id: string) => [...couponKeys.all, "detail", id] as const,
  redemptions: (couponId: string) =>
    [...couponKeys.all, "redemptions", couponId] as const,
  grants: (couponId: string) =>
    [...couponKeys.all, "grants", couponId] as const,
  userSearch: (q: string) => [...couponKeys.all, "user-search", q] as const,
};

// 사용자 이름은 서버가 profiles 에서 붙인다. 조회에 실패했거나 게스트 결제면 null 이다.
export const userSummarySchema = z
  .object({ name: z.string().nullable(), email: z.string().nullable() })
  .nullable();

export const redemptionSchema = z.looseObject({
  id: z.number(),
  coupon_id: z.string(),
  order_id: z.string().nullish(),
  user_id: z.string().nullable(),
  discount_amount: z.number(),
  created_at: z.string(),
  voided_at: z.string().nullable(),
  void_reason: z.string().nullish(),
  // 서비스 제공으로 받은 줄만 학생이 있다. 탈퇴하면 비워진다.
  student_id: z.string().nullish(),
  student_name: z.string().nullish(),
  user: userSummarySchema,
});

export const redemptionListSchema = z.object({
  items: z.array(redemptionSchema),
});

export const couponCodeSchema = z.object({ code: z.string() });

export const couponCodeListSchema = z.object({
  items: z.array(couponCodeSchema),
});

export const grantSchema = z.looseObject({
  id: z.number(),
  coupon_id: z.string(),
  user_id: z.string(),
  granted_at: z.string(),
  granted_by: z.string(),
  // 발급분 자체의 사용 기한. NULL 이면 무기한.
  valid_until: z.string().nullable(),
  revoked_at: z.string().nullable(),
  revoke_reason: z.string().nullish(),
  user: userSummarySchema,
});

export const grantListSchema = z.object({ items: z.array(grantSchema) });

// 적용 범위(CPN-02#7)와 적용 제외 상품(CPN-02#8)에서 고를 대상.
export const couponScopeOptionsSchema = z.object({
  categories: z.array(z.object({ key: z.string(), name: z.string() })),
  products: z.array(
    z.object({ id: z.string(), name: z.string(), categoryName: z.string() }),
  ),
});

/** 특정 고객 검색 결과. 전화번호는 서버가 가운데를 가려 보낸다(원 번호는 나가지 않는다). */
export const foundUserSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
});

export const userSearchSchema = z.object({ items: z.array(foundUserSchema) });

/** 특정 그룹 검색 결과 한 곳: 소속코드와 기관 이름(CPN-02-1#1.1). */
export const foundGroupSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
});

export const groupSearchSchema = z.object({
  items: z.array(foundGroupSchema),
});

/** 쿠폰 한 건(GET /:id). 대상을 정한 쿠폰은 화면에 보일 소속이나 고객을 함께 싣는다. */
export const couponDetailSchema = couponSchema.extend({
  target_groups: z.array(foundGroupSchema).optional(),
  target_customer: foundUserSchema.nullable().optional(),
});

/** 발급(fn_grant_coupon)과 회수(fn_revoke_coupon_grant) rpc 가 돌려주는 coupon_grants 행. 사용자 요약은 목록 조회에서만 붙는다. */
export const grantResultSchema = grantSchema.omit({ user: true });

/** 무효화(fn_void_coupon_redemption) rpc 가 돌려주는 coupon_redemptions 행. */
export const redemptionResultSchema = redemptionSchema.omit({ user: true });
