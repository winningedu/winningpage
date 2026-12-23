// 쿠폰 계약의 기관 공용 코드(CPN-05#5): 기관마다 공용 코드 하나와 기관별 한도.

import { describe, expect, test } from "vitest";
import { couponSaveBody } from "#shared/coupon/contract.js";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";

const ORG = {
  slug: "org-code",
  code: null,
  tenant_id: null,
  title: "기관 공용 코드",
  discount_type: "amount",
  discount_amount: 1000,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 0,
  is_active: true,
  stackable: false,
  grant_type: "auto",
  grant_on_signup: false,
  grant_on_first_order: false,
  grant_after_30_days: false,
  valid_from: null,
  valid_until: null,
  max_uses_per_user: null,
  max_redemptions: 10,
  code_shape: "org",
  org_codes: [
    { tenant_id: TENANT_A, code: "  school-a  ", max_redemptions: 3 },
    { tenant_id: TENANT_B, code: "school-b", max_redemptions: null },
  ],
} as const;

function issues(body: unknown) {
  const result = couponSaveBody.safeParse(body);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
}

describe("기관 공용 코드 쿠폰 계약", () => {
  test("CPN-05#5.2 기관마다 코드 하나를 받고 코드의 앞뒤 공백을 걷는다", () => {
    const parsed = couponSaveBody.parse(ORG);
    expect(parsed.code_shape).toBe("org");
    expect(parsed.org_codes?.map((row) => row.code)).toEqual([
      "school-a",
      "school-b",
    ]);
  });

  test("CPN-05#5.4 기관별 한도를 비우면 한도 없음으로 받는다", () => {
    expect(
      couponSaveBody.parse(ORG).org_codes?.[1]?.max_redemptions,
    ).toBeNull();
  });

  test("CPN-05#5.6 기관별 한도는 1 이상의 정수만 받고 그 칸을 짚는다", () => {
    for (const limit of [0, -1, 1.5]) {
      const found = issues({
        ...ORG,
        org_codes: [{ tenant_id: TENANT_A, code: "a", max_redemptions: limit }],
      });
      expect(found.map((issue) => issue.path)).toEqual([
        "org_codes.0.max_redemptions",
      ]);
      expect(found[0]?.message).toContain("기관별 한도");
    }
  });

  test("CPN-05#5.6 기관별 한도가 총 발행 수량보다 크면 그 칸을 짚어 막는다", () => {
    const found = issues({
      ...ORG,
      org_codes: [{ tenant_id: TENANT_A, code: "a", max_redemptions: 11 }],
    });
    expect(found).toEqual([
      {
        path: "org_codes.0.max_redemptions",
        message: "기관별 한도는 총 발행 수량(10)보다 클 수 없어요.",
      },
    ]);
  });

  test("CPN-05#5.6 총 발행 수량이 비어 있으면 기관별 한도의 위쪽을 막지 않는다", () => {
    expect(
      issues({
        ...ORG,
        max_redemptions: null,
        org_codes: [{ tenant_id: TENANT_A, code: "a", max_redemptions: 99999 }],
      }),
    ).toEqual([]);
  });

  test("CPN-05#5.6 같은 기관이나 같은 코드를 두 번 넣으면 막는다", () => {
    expect(
      issues({
        ...ORG,
        org_codes: [
          { tenant_id: TENANT_A, code: "a", max_redemptions: null },
          { tenant_id: TENANT_A, code: "b", max_redemptions: null },
        ],
      }).map((issue) => issue.path),
    ).toEqual(["org_codes.1.tenant_id"]);
    expect(
      issues({
        ...ORG,
        org_codes: [
          { tenant_id: TENANT_A, code: "ab", max_redemptions: null },
          { tenant_id: TENANT_B, code: "AB", max_redemptions: null },
        ],
      }).map((issue) => issue.path),
    ).toEqual(["org_codes.1.code"]);
  });

  test("CPN-05#5.6 등록은 기관을 한 곳 이상 넣어야 하고 임시저장은 비워도 된다", () => {
    expect(issues({ ...ORG, org_codes: [] })).toEqual([
      {
        path: "org_codes",
        message: "기관과 공용 코드를 한 곳 이상 넣어 주세요.",
      },
    ]);
    expect(issues({ ...ORG, org_codes: null }).map((i) => i.path)).toEqual([
      "org_codes",
    ]);
    expect(issues({ ...ORG, is_draft: true, org_codes: [] })).toEqual([]);
  });

  test("CPN-05#5.6 임시저장은 한도가 총 발행 수량보다 커도 그대로 둔다", () => {
    expect(
      issues({
        ...ORG,
        is_draft: true,
        org_codes: [{ tenant_id: TENANT_A, code: "a", max_redemptions: 11 }],
      }),
    ).toEqual([]);
  });

  test("CPN-05#5.1 기관 공용 코드 쿠폰은 조건형이고 직접 정한 코드와 발행 대상이 없다", () => {
    for (const patch of [
      { code: "SHARED" },
      { grant_type: "granted", max_uses_per_user: 1 },
      { grant_on_signup: true },
      { grant_on_first_order: true },
      { target_type: "customer", target_user_id: TENANT_A },
    ]) {
      expect(issues({ ...ORG, ...patch }).map((i) => i.path)).toContain(
        "code_shape",
      );
    }
  });

  test("기관 공용 코드 쿠폰은 기관 칸(tenant_id)을 같이 쓰지 못한다", () => {
    expect(issues({ ...ORG, tenant_id: TENANT_A }).length).toBeGreaterThan(0);
  });

  test("기관 목록은 코드 모양이 기관 공용 코드일 때만 받는다", () => {
    expect(
      issues({ ...ORG, code_shape: "random", max_redemptions: 5 }).map(
        (i) => i.path,
      ),
    ).toContain("org_codes");
  });

  test("총 발행 수량이 비어 있어도 기관 공용 코드 쿠폰은 등록한다", () => {
    expect(
      issues({ ...ORG, max_redemptions: null, org_codes: [] }),
    ).not.toEqual([]);
    expect(
      issues({
        ...ORG,
        max_redemptions: null,
        org_codes: [{ tenant_id: TENANT_A, code: "a", max_redemptions: null }],
      }),
    ).toEqual([]);
  });
});
