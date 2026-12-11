// 상품 관리 계약: 서버가 검증하는 요청 스키마와 브라우저가 검증하는 응답 스키마.

import { describe, expect, test } from "vitest";
import {
  adminProductSchema,
  categoryCreateBody,
  categoryKeyParams,
  categoryUpdateBody,
  PRODUCT_ERROR,
  productIdParams,
  productListSchema,
  productUpdateBody,
} from "#shared/products/contract.js";

const PRODUCT = {
  id: "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11",
  service_key: "goal",
  service_name: "목표관리",
  name: "목표관리 1개월",
  list_price: 10000,
  price: 9000,
  is_recommended: false,
  is_active: true,
  is_orderable: true,
  created_at: "2026-12-01T00:00:00Z",
  badge: null,
  display_starts_on: null,
  display_ends_on: null,
  duration_months: 1,
  session_quota: null,
  validity_days: null,
  base_monthly_price: null,
  program_key: "target",
  tenant_id: null,
  is_bundle: false,
  components: [],
};

describe("categoryCreateBody", () => {
  test("이름 앞뒤 공백을 걷고 설명은 선택이다", () => {
    expect(categoryCreateBody.parse({ name: "  새 카테고리  " })).toEqual({
      name: "새 카테고리",
    });
  });

  test("빈 이름과 51자 이름은 거른다", () => {
    expect(categoryCreateBody.safeParse({ name: "   " }).success).toBe(false);
    expect(
      categoryCreateBody.safeParse({ name: "가".repeat(51) }).success,
    ).toBe(false);
    expect(
      categoryCreateBody.safeParse({ name: "가".repeat(50) }).success,
    ).toBe(true);
  });

  test("설명은 앞뒤 공백을 걷고 빈 문자열은 null 이 되며 null 도 받는다", () => {
    expect(
      categoryCreateBody.parse({ name: "a", description: "  설명  " })
        .description,
    ).toBe("설명");
    expect(
      categoryCreateBody.parse({ name: "a", description: "  " }).description,
    ).toBeNull();
    expect(
      categoryCreateBody.parse({ name: "a", description: null }).description,
    ).toBeNull();
  });

  test("설명은 500자까지다", () => {
    expect(
      categoryCreateBody.safeParse({ name: "a", description: "가".repeat(501) })
        .success,
    ).toBe(false);
  });
});

describe("categoryUpdateBody", () => {
  test("설명만 받고 빈 문자열은 null 이 된다", () => {
    expect(categoryUpdateBody.parse({ description: "" })).toEqual({
      description: null,
    });
  });
});

describe("params 와 상품 본문", () => {
  test("카테고리 key 는 비어 있지 않아야 하고 상품 id 는 uuid 여야 한다", () => {
    expect(categoryKeyParams.safeParse({ key: "" }).success).toBe(false);
    expect(categoryKeyParams.safeParse({ key: "goal" }).success).toBe(true);
    expect(productIdParams.safeParse({ id: "x" }).success).toBe(false);
    expect(productIdParams.safeParse({ id: PRODUCT.id }).success).toBe(true);
  });

  // PRD-03#2.1: 수정 화면의 칸은 등록 화면과 같다. pricing, terms 가 null 이면 저장된 값을 그대로 둔다.
  test("상품 수정 본문은 화면의 칸을 모두 받는다", () => {
    const body = {
      name: "성장설계 1개월",
      summary: null,
      status: "hidden",
      is_recommended: true,
      display_starts_on: null,
      display_ends_on: null,
      base_monthly_price: null,
      tenant_id: null,
      pricing: null,
      terms: null,
    };
    expect(productUpdateBody.parse(body)).toEqual(body);
    expect(
      productUpdateBody.safeParse({ ...body, is_recommended: "true" }).success,
    ).toBe(false);
    expect(productUpdateBody.safeParse({ is_recommended: true }).success).toBe(
      false,
    );
  });
});

describe("응답 스키마", () => {
  test("상품 목록은 카테고리와 상품을 함께 담는다", () => {
    const body = {
      categories: [{ key: "goal", name: "목표관리", description: null }],
      items: [PRODUCT],
    };
    expect(productListSchema.parse(body)).toEqual(body);
    expect(
      adminProductSchema.safeParse({ ...PRODUCT, price: 1.5 }).success,
    ).toBe(false);
  });

  test("중복 카테고리 problem code 를 낸다", () => {
    expect(PRODUCT_ERROR.PRODUCT_CATEGORY_DUPLICATE).toBe(
      "PRODUCT_CATEGORY_DUPLICATE",
    );
  });
});
