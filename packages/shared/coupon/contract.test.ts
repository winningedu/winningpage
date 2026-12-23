// 쿠폰 계약: 서버가 검증하는 요청 스키마와 브라우저가 검증하는 응답 스키마.

import { describe, expect, test } from "vitest";
import {
  COUPON_DISCOUNT_TYPES,
  COUPON_ERROR,
  COUPON_GRANT_TYPES,
  couponListSchema,
  couponSaveBody,
  grantBody,
  grantResultSchema,
  reasonBody,
  redemptionResultSchema,
  userSearchQuery,
} from "#shared/coupon/contract.js";

const PAYLOAD = {
  slug: "welcome",
  code: null,
  tenant_id: null,
  title: "가입 환영",
  discount_type: "amount",
  discount_amount: 1000,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 0,
  is_active: true,
  stackable: false,
  grant_type: "granted",
  grant_on_signup: false,
  valid_from: null,
  valid_until: null,
  max_uses_per_user: 1,
  max_redemptions: null,
} as const;

describe("couponSaveBody", () => {
  test("문자열 앞뒤 공백을 걷는다", () => {
    expect(couponSaveBody.parse({ ...PAYLOAD, slug: "  a  " }).slug).toBe("a");
  });

  test("행 스냅샷의 id, created_at, org_code 는 버리고 17개 키만 남긴다", () => {
    const parsed = couponSaveBody.parse({
      ...PAYLOAD,
      id: "x",
      created_at: "2026-01-01T00:00:00Z",
      org_code: "o",
    });
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(PAYLOAD).sort());
  });

  test("임시저장 여부 is_draft 는 boolean 으로 받아 남기고 ended_at 은 버린다", () => {
    const parsed = couponSaveBody.parse({
      ...PAYLOAD,
      is_draft: true,
      ended_at: "2026-01-01T00:00:00Z",
    });
    expect(parsed.is_draft).toBe(true);
    expect(parsed).not.toHaveProperty("ended_at");
    expect(
      couponSaveBody.safeParse({ ...PAYLOAD, is_draft: "yes" }).success,
    ).toBe(false);
  });

  test("coupons 컬럼이 아닌 키는 거부한다", () => {
    expect(couponSaveBody.safeParse({ ...PAYLOAD, extra: 1 }).success).toBe(
      false,
    );
  });

  test("소속 쿠폰에 발급형은 tenant_id 경로로 거부한다", () => {
    const result = couponSaveBody.safeParse({
      ...PAYLOAD,
      tenant_id: "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["tenant_id"]);
  });

  test("사용 시작일은 날짜만 받고 빠뜨리면 거부한다", () => {
    expect(
      couponSaveBody.parse({ ...PAYLOAD, valid_from: "2026-09-01" }).valid_from,
    ).toBe("2026-09-01");
    expect(
      couponSaveBody.safeParse({
        ...PAYLOAD,
        valid_from: "2026-09-01T00:00:00Z",
      }).success,
    ).toBe(false);
    const { valid_from: _omitted, ...withoutStart } = PAYLOAD;
    expect(couponSaveBody.safeParse(withoutStart).success).toBe(false);
  });

  test("비율 할인은 할인 금액 없이 할인 비율과 최대 할인 금액을 받는다", () => {
    const parsed = couponSaveBody.parse({
      ...PAYLOAD,
      discount_type: "rate",
      discount_amount: null,
      discount_rate: 10,
      max_discount_amount: 15000,
    });
    expect(parsed).toMatchObject({
      discount_type: "rate",
      discount_amount: null,
      discount_rate: 10,
      max_discount_amount: 15000,
    });
  });

  test("혜택 종류는 금액 할인과 비율 할인 두 값만 받고 빠뜨리면 거부한다", () => {
    expect(COUPON_DISCOUNT_TYPES).toEqual(["amount", "rate"]);
    expect(
      couponSaveBody.safeParse({ ...PAYLOAD, discount_type: "free" }).success,
    ).toBe(false);
    const { discount_type: _omitted, ...withoutType } = PAYLOAD;
    expect(couponSaveBody.safeParse(withoutType).success).toBe(false);
  });

  test("할인 비율과 금액은 정수만 받는다", () => {
    expect(
      couponSaveBody.safeParse({
        ...PAYLOAD,
        discount_type: "rate",
        discount_amount: null,
        discount_rate: 10.5,
      }).success,
    ).toBe(false);
    expect(
      couponSaveBody.safeParse({ ...PAYLOAD, max_discount_amount: 1.5 })
        .success,
    ).toBe(false);
  });

  // 모든 쿠폰은 단독으로만 사용한다(CPN-02#6).
  test("다른 쿠폰과 함께 쓰는 값(stackable true)은 stackable 경로로 거부한다", () => {
    const result = couponSaveBody.safeParse({ ...PAYLOAD, stackable: true });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["stackable"]);
  });

  test("grant_type 은 계약의 두 값만 받는다", () => {
    expect(COUPON_GRANT_TYPES).toEqual(["auto", "granted"]);
    expect(
      couponSaveBody.safeParse({ ...PAYLOAD, grant_type: "manual" }).success,
    ).toBe(false);
  });
});

// CPN-02#7, #8: 적용 범위 셋 중 하나와 적용 제외 상품.
describe("couponSaveBody 적용 범위", () => {
  const PRODUCT = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";

  test("범위 종류, 고른 카테고리와 상품, 적용 제외 상품을 저장한다", () => {
    const parsed = couponSaveBody.parse({
      ...PAYLOAD,
      scope_type: "category",
      scope_category_keys: ["goal"],
      scope_product_ids: [],
      excluded_product_ids: [PRODUCT],
    });
    expect(parsed).toMatchObject({
      scope_type: "category",
      scope_category_keys: ["goal"],
      excluded_product_ids: [PRODUCT],
    });
    expect(
      couponSaveBody.safeParse({ ...PAYLOAD, scope_type: "brand" }).success,
    ).toBe(false);
  });

  test("특정 카테고리와 특정 상품은 고른 것이 없으면 거부한다", () => {
    const category = couponSaveBody.safeParse({
      ...PAYLOAD,
      scope_type: "category",
      scope_category_keys: [],
    });
    expect(category.error?.issues[0]?.path).toEqual(["scope_category_keys"]);
    const product = couponSaveBody.safeParse({
      ...PAYLOAD,
      scope_type: "product",
    });
    expect(product.error?.issues[0]?.path).toEqual(["scope_product_ids"]);
  });
});

describe("작은 요청 스키마", () => {
  test("발급은 uuid userId", () => {
    expect(grantBody.safeParse({ userId: "x" }).success).toBe(false);
  });

  test("사유는 선택이다", () => {
    expect(reasonBody.parse({})).toEqual({});
  });

  test("검색어는 1자에서 100자", () => {
    expect(userSearchQuery.safeParse({ q: "" }).success).toBe(false);
    expect(userSearchQuery.safeParse({ q: "a".repeat(101) }).success).toBe(
      false,
    );
    expect(userSearchQuery.parse({ q: "a".repeat(100) }).q).toHaveLength(100);
  });
});

describe("자동발급 조건과 발급분 기한(CPN-03#3, #7)", () => {
  const auto = {
    grant_on_first_order: true,
    valid_days: 30,
    no_expiry: false,
  };

  test("첫 주문 조건, N일, 제한 없음을 받아 남긴다", () => {
    expect(couponSaveBody.parse({ ...PAYLOAD, ...auto })).toMatchObject(auto);
  });

  test("발행 대상과 첫 주문 조건은 함께 받지 않는다", () => {
    const targeted = {
      ...PAYLOAD,
      tenant_id: null,
      grant_type: "granted",
      grant_on_signup: false,
      target_type: "all",
    };
    expect(couponSaveBody.safeParse(targeted).success).toBe(true);
    expect(
      couponSaveBody.safeParse({ ...targeted, grant_on_first_order: true })
        .success,
    ).toBe(false);
  });

  test("서비스 이용 30일 조건을 받아 남기고 발행 대상, 코드와는 함께 받지 않는다 (CPN-03#3.2)", () => {
    const after = {
      ...PAYLOAD,
      tenant_id: null,
      grant_type: "granted",
      grant_on_signup: false,
      grant_after_30_days: true,
    };
    expect(couponSaveBody.parse(after)).toMatchObject({
      grant_after_30_days: true,
    });
    expect(
      couponSaveBody.safeParse({ ...after, target_type: "all" }).success,
    ).toBe(false);
  });

  test("행 스냅샷의 등록 시각은 버린다 (CPN-03#3.8)", () => {
    const parsed = couponSaveBody.parse({
      ...PAYLOAD,
      registered_at: "2026-12-01T00:00:00Z",
    });
    expect(parsed).not.toHaveProperty("registered_at");
  });

  test("N일은 정수만 받는다", () => {
    expect(
      couponSaveBody.safeParse({ ...PAYLOAD, valid_days: 1.5 }).success,
    ).toBe(false);
  });
});

describe("응답 스키마", () => {
  test("쿠폰 행은 사용 시작일을 읽는다", () => {
    const row = {
      id: "c1",
      slug: "s",
      code: null,
      title: "t",
      discount_type: "amount",
      discount_amount: 1000,
      discount_rate: null,
      max_discount_amount: null,
      min_amount: 0,
      valid_from: "2026-09-01",
      valid_until: "2026-09-30",
      max_uses_per_user: null,
      max_redemptions: null,
      stackable: false,
      grant_type: "auto",
      grant_on_signup: false,
      grant_on_first_order: false,
      grant_after_30_days: false,
      valid_days: null,
      no_expiry: false,
      target_type: null,
      target_tenant_ids: null,
      is_active: true,
      is_draft: false,
      ended_at: null,
      tenant_id: null,
      scope_type: "all",
      scope_category_keys: [],
      scope_product_ids: [],
      excluded_product_ids: [],
    };
    expect(
      couponListSchema.parse({
        items: [row],
        redemptionStats: null,
        grantedCouponIds: null,
        tenants: null,
      }).items[0]?.valid_from,
    ).toBe("2026-09-01");
    expect(
      couponListSchema.safeParse({
        items: [{ ...row, valid_from: undefined }],
        redemptionStats: null,
        grantedCouponIds: null,
        tenants: null,
      }).success,
    ).toBe(false);
  });

  test("비율 할인 쿠폰 행은 할인 금액 없이 할인 비율과 최대 할인 금액을 읽는다", () => {
    const row = {
      id: "c2",
      slug: "rate",
      code: null,
      title: "t",
      discount_type: "rate",
      discount_amount: null,
      discount_rate: 10,
      max_discount_amount: null,
      min_amount: 30000,
      valid_from: null,
      valid_until: null,
      max_uses_per_user: null,
      max_redemptions: null,
      stackable: false,
      grant_type: "auto",
      grant_on_signup: false,
      grant_on_first_order: false,
      grant_after_30_days: false,
      valid_days: null,
      no_expiry: false,
      target_type: null,
      target_tenant_ids: null,
      is_active: true,
      is_draft: false,
      ended_at: null,
      tenant_id: null,
      scope_type: "all",
      scope_category_keys: [],
      scope_product_ids: [],
      excluded_product_ids: [],
    };
    expect(
      couponListSchema.parse({
        items: [row],
        redemptionStats: null,
        grantedCouponIds: null,
        tenants: null,
      }).items[0],
    ).toMatchObject({
      discount_type: "rate",
      discount_amount: null,
      discount_rate: 10,
      max_discount_amount: null,
    });
  });

  test("목록은 곁가지가 null 이어도 받는다", () => {
    expect(
      couponListSchema.parse({
        items: [],
        redemptionStats: null,
        grantedCouponIds: null,
        tenants: null,
      }),
    ).toEqual({
      items: [],
      redemptionStats: null,
      grantedCouponIds: null,
      tenants: null,
    });
  });
});

describe("COUPON_ERROR", () => {
  test("키와 값이 같다", () => {
    for (const [key, value] of Object.entries(COUPON_ERROR)) {
      expect(value).toBe(key);
    }
  });
});

// 발급, 회수, 무효화 rpc 가 돌려주는 행(사용자 요약 user 는 목록 조회에서만 붙는다).
describe("rpc 결과 행", () => {
  const grant = {
    id: 5,
    coupon_id: "c1",
    user_id: "u1",
    granted_at: "2026-11-24T00:00:00Z",
    granted_by: "admin-1",
    valid_until: null,
    revoked_at: null,
    revoke_reason: null,
  };
  const redemption = {
    id: 7,
    coupon_id: "c1",
    order_id: "o1",
    user_id: "u1",
    discount_amount: 1000,
    created_at: "2026-11-24T00:00:00Z",
    voided_at: "2026-11-25T00:00:00Z",
    void_reason: "중복",
  };

  test("발급 행은 그대로 읽는다", () => {
    expect(grantResultSchema.parse(grant)).toEqual(grant);
    expect(
      grantResultSchema.parse({
        ...grant,
        revoked_at: "2026-11-25T00:00:00Z",
        revoke_reason: "회수",
      }).revoked_at,
    ).toBe("2026-11-25T00:00:00Z");
  });

  test("사용 이력 행은 그대로 읽는다", () => {
    expect(redemptionResultSchema.parse(redemption)).toEqual(redemption);
    expect(
      redemptionResultSchema.parse({ ...redemption, user_id: null }).user_id,
    ).toBeNull();
  });

  test.each([
    ["빈 객체", {}],
    ["id 없음", { ...grant, id: undefined }],
    ["id 가 문자열", { ...grant, id: "5" }],
  ])("발급 행이 %s 이면 거른다", (_label, body) => {
    expect(grantResultSchema.safeParse(body).success).toBe(false);
  });

  test.each([
    ["빈 객체", {}],
    ["discount_amount 없음", { ...redemption, discount_amount: undefined }],
  ])("사용 이력 행이 %s 이면 거른다", (_label, body) => {
    expect(redemptionResultSchema.safeParse(body).success).toBe(false);
  });
});
