// 상품 관리 API 계약. 서버(apps/api/_routes/admin/products.ts)는 요청 스키마로 검증하고, 브라우저는 응답 스키마로 검증한다.

import { z } from "zod";
import { uuidId } from "#shared/http/params.js";

type PackageFields = z.output<typeof packageFields>;

/** 상품 관리 라우트의 도메인 problem code. 공통 코드는 packages/shared/http/codes.ts 다. */
export const PRODUCT_ERROR = {
  PRODUCT_CATEGORY_DUPLICATE: "PRODUCT_CATEGORY_DUPLICATE",
  PRODUCT_KEY_CONFLICT: "PRODUCT_KEY_CONFLICT",
  PRODUCT_ORDER_STALE: "PRODUCT_ORDER_STALE",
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

// products.duration_months, session_quota 의 int4 양수.
const positiveInt = z.number().int().min(1).max(2_147_483_647);

/** 이용권(회차) 상품의 유효 일수. 약관을 고치기 전에는 30일뿐이다(PRD-02#8.4, #8.6). */
export const PASS_VALIDITY_DAYS = 30;

const productName = z.string().trim().min(1).max(100);

// 할인율 %. null 은 할인 없음이다. 판매가는 보내지 않고 서버가 계산한다.
const discountRatePercent = z.number().int().min(1).max(99).nullable();

// 판매 중, 결제를 막고 보이기만 하는 값, 숨김.
const productStatus = z.enum(["selling", "payment_closed", "hidden"]);

/** 유효기간 설정. day 는 일자 입력, month 는 월 입력이다. 비운 칸은 null 이다. */
const productValidity = z.object({
  unit: z.enum(["day", "month"]),
  value: positiveInt.nullable(),
});

// 부여 함수가 읽는 이용 조건. 등록 본문에는 펼쳐 담고 수정 본문에는 terms 로 담는다.
const productTerms = z.object({
  validity: productValidity,
  session_quota: positiveInt.nullable(),
});

// 월 입력은 값이 있어야 하고, 일자 입력은 횟수 상품(30일)이어야 한다.
const validityFits = ({
  validity,
  session_quota,
}: z.output<typeof productTerms>) =>
  validity.unit === "month"
    ? validity.value !== null
    : session_quota !== null && validity.value === PASS_VALIDITY_DAYS;

// 노출 기간은 비워 두거나 두 일자를 함께 넣고, 마감이 시작보다 이르지 않다.
const displayPeriodFits = (startsOn: string | null, endsOn: string | null) =>
  startsOn === null || endsOn === null
    ? startsOn === endsOn
    : startsOn <= endsOn;

/**
 * 단일 상품 등록 본문. id 는 화면이 만드는 uuid 이고 다시 보내도 같은 상품이 되는 자원 키다.
 * 상태는 판매 중, 결제를 막고 보이기만 하는 값, 숨김 셋이다.
 * 노출 기간은 비워 두거나 시작 일자와 마감 일자를 함께 넣는다.
 * session_quota 가 null 이면 횟수를 두지 않는다.
 * 일자 입력은 횟수 상품(30일)에만 쓴다. 횟수 없는 일자는 결제 부여가 받지 않는다.
 */
export const productCreateBody = z
  .object({
    id: uuidId,
    category_key: z.string().min(1),
    name: productName,
    summary: optionalText,
    list_price: won,
    discount_rate: discountRatePercent,
    // 장기이용 할인 상품의 기준 월 정가. 그 밖의 상품은 보내도 저장하지 않는다.
    base_monthly_price: positiveInt.nullable().default(null),
    status: productStatus,
    is_recommended: z.boolean().default(false),
    display_starts_on: calendarDate,
    display_ends_on: calendarDate,
    // 노출 범위를 한 소속으로 좁히면 그 소속, 전체 노출이면 null 이다(PRD-02#5).
    tenant_id: uuidId.nullable().default(null),
    validity: productValidity,
    session_quota: positiveInt.nullable(),
  })
  .refine(validityFits, { path: ["validity"] })
  .refine(
    (body) => displayPeriodFits(body.display_starts_on, body.display_ends_on),
    { path: ["display_ends_on"] },
  );

/**
 * 단일 상품 수정 본문(PRD-03#2). 화면의 칸을 모두 보낸다.
 * pricing, terms 가 null 이면 저장된 정상가와 판매가, 유효기간과 횟수를 그대로 둔다.
 */
export const productUpdateBody = z
  .object({
    name: productName,
    summary: optionalText.unwrap(),
    status: productStatus,
    is_recommended: z.boolean(),
    display_starts_on: z.iso.date().nullable(),
    display_ends_on: z.iso.date().nullable(),
    // 장기이용 할인 상품의 기준 월 정가. 그 밖의 상품은 보내도 저장하지 않는다.
    base_monthly_price: positiveInt.nullable(),
    // 보내지 않으면 저장된 노출 범위를 그대로 둔다. null 은 전체 노출이다.
    tenant_id: uuidId.nullable().optional(),
    pricing: z
      .object({ list_price: won, discount_rate: discountRatePercent })
      .nullable(),
    terms: productTerms.refine(validityFits, { path: ["validity"] }).nullable(),
  })
  .refine(
    (body) => displayPeriodFits(body.display_starts_on, body.display_ends_on),
    { path: ["display_ends_on"] },
  );

const packageComponentBody = z
  .object({
    // 고른 상품. 구성 칸이 생기기 전에 만든 구성만 null 이다.
    product_id: uuidId.nullable(),
    program_key: z.string().min(1),
    duration_months: positiveInt.nullable(),
    session_quota: positiveInt.nullable(),
    // 구성의 개별 정가(PRD-04#5). 0 원은 증정이다.
    list_price: won,
  })
  .refine(
    (component) =>
      component.duration_months !== null || component.session_quota !== null,
    { path: ["duration_months"] },
  );

const packageFields = z.object({
  name: productName,
  summary: optionalText.unwrap(),
  list_price: won,
  // 패키지는 할인율 없이 판매가를 직접 넣는다.
  price: won,
  tenant_id: uuidId.nullable(),
  display_starts_on: z.iso.date().nullable(),
  display_ends_on: z.iso.date().nullable(),
  status: productStatus,
  is_recommended: z.boolean(),
  // 고른 순서다. 같은 서비스는 한 번만 담는다.
  components: z
    .array(packageComponentBody)
    .min(1)
    .refine(
      (items) =>
        new Set(items.map((item) => item.program_key)).size === items.length,
    ),
});

const priceFits = ({ list_price, price }: PackageFields) => price <= list_price;
const periodFits = (body: PackageFields) =>
  displayPeriodFits(body.display_starts_on, body.display_ends_on);

/** 패키지 상품 수정 본문. 카테고리는 바꾸지 않는다. */
export const packageUpdateBody = packageFields
  .refine(priceFits, { path: ["price"] })
  .refine(periodFits, { path: ["display_ends_on"] });

/** 패키지 상품 등록 본문. id 는 화면이 만드는 uuid 이고 다시 보내도 같은 상품이 되는 자원 키다. */
export const packageCreateBody = packageFields
  .extend({ id: uuidId, category_key: z.string().min(1) })
  .refine(priceFits, { path: ["price"] })
  .refine(periodFits, { path: ["display_ends_on"] });

const unique = (values: string[]) => new Set(values).size === values.length;

/**
 * 노출 순서 저장 본문. 순서 창에 보이는 카테고리를 고른 순서로, 카테고리마다 상품 id 를 고른 순서로 모두 담는다.
 * 지금 보이는 목록과 같은지는 저장 함수가 본다.
 */
export const productOrderBody = z.object({
  categories: z
    .array(
      z.object({
        key: z.string().min(1),
        product_ids: z.array(uuidId).min(1).refine(unique),
      }),
    )
    .refine((items) => unique(items.map((item) => item.key))),
});

// ---------------------------------------------------------------------------
// 응답
// ---------------------------------------------------------------------------

export const productCategorySchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
});

export const productComponentSchema = z.object({
  program_key: z.string(),
  // 구성 칸이 생기기 전에 만든 패키지 구성은 null 이다.
  component_product_id: z.string().nullable(),
  duration_months: z.number().int().nullable(),
  session_quota: z.number().int().nullable(),
  list_price: z.number().int(),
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
  // 수정 화면이 채워 여는 저장 값(PRD-03#2.2). 상품 간단 설명은 badge 다.
  badge: z.string().nullable(),
  display_starts_on: z.string().nullable(),
  display_ends_on: z.string().nullable(),
  duration_months: z.number().int().nullable(),
  session_quota: z.number().int().nullable(),
  validity_days: z.number().int().nullable(),
  base_monthly_price: z.number().int().nullable(),
  // 이용권을 내주는 서비스. 패키지 상품은 구성이 서비스를 정해 null 이다.
  program_key: z.string().nullable(),
  // 노출 범위를 한 소속으로 좁힌 상품이면 그 소속, 전체 노출이면 null 이다.
  tenant_id: z.string().nullable(),
  // 묶음 상품(bundle_items 행이 있는 상품)이면 true.
  is_bundle: z.boolean(),
  // 패키지 구성. 고른 순서다. 단일 상품은 빈 배열이다.
  components: z.array(productComponentSchema),
});

export const tenantOptionSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
});

export const tenantOptionListSchema = z.object({
  items: z.array(tenantOptionSchema),
});

/** 노출 순서 창의 내용. 판매 중과 제공 예정 상품만(추가 이용권 제외) 지금 순서대로 담는다. */
export const productOrderSchema = z.object({
  categories: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      products: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          tenant_id: z.string().nullable(),
        }),
      ),
    }),
  ),
});

export const productListSchema = z.object({
  categories: z.array(productCategorySchema),
  items: z.array(adminProductSchema),
});
