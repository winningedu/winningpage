import { describe, expect, test } from "vitest";
import { couponSaveBody, redemptionSchema } from "#shared/coupon/contract.js";
import { SERVICE_COUPON_PROGRAMS } from "#shared/coupon/service.js";

const BASE = {
  slug: "svc",
  code: null,
  tenant_id: null,
  title: "무료 진단",
  discount_type: "amount",
  discount_amount: null,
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
  benefit_type: "service",
  service_program_key: "diagnose",
  service_sessions: 1,
  service_months: null,
} as const;

const paths = (body: object) =>
  couponSaveBody.safeParse(body).error?.issues.map((i) => i.path.join(".")) ??
  [];

describe("서비스 제공 쿠폰 계약", () => {
  test("제공할 서비스는 여섯 가지다 (CPN-02#4.12)", () => {
    expect(SERVICE_COUPON_PROGRAMS.map((p) => p.label)).toEqual([
      "학습진단",
      "목표관리",
      "성장설계",
      "수행평가",
      "심화탐구",
      "자기평가",
    ]);
  });

  test("횟수와 제한 없는 이용기간을 받는다 (CPN-02#4.11) (CPN-02#4.13)", () => {
    expect(couponSaveBody.parse(BASE)).toMatchObject({
      benefit_type: "service",
      service_sessions: 1,
      service_months: null,
    });
  });

  test("서비스와 횟수가 없으면 거부한다 (CPN-02#4.11)", () => {
    expect(paths({ ...BASE, service_program_key: null })).toEqual([
      "service_program_key",
    ]);
    expect(paths({ ...BASE, service_sessions: null })).toEqual([
      "service_sessions",
    ]);
  });

  test("목표관리는 횟수 없이 이용기간이 필수다 (CPN-02#4.12)", () => {
    const goal = { ...BASE, service_program_key: "target" };
    expect(paths(goal)).toEqual(["service_sessions"]);
    expect(paths({ ...goal, service_sessions: null })).toEqual([
      "service_months",
    ]);
    expect(
      paths({ ...goal, service_sessions: null, service_months: 3 }),
    ).toEqual([]);
  });

  test("결제에 쓰는 값은 받지 않는다 (CPN-02#4.14)", () => {
    expect(paths({ ...BASE, discount_amount: 1000 })).toEqual(["benefit_type"]);
    expect(paths({ ...BASE, min_amount: 1000 })).toEqual(["benefit_type"]);
    expect(
      paths({ ...BASE, scope_type: "category", scope_category_keys: ["a"] }),
    ).toEqual(["benefit_type"]);
  });

  test("할인 쿠폰은 서비스 칸을 받지 않는다 (CPN-02#4.6)", () => {
    expect(
      paths({ ...BASE, benefit_type: "discount", discount_amount: 1000 }),
    ).toEqual(["benefit_type"]);
  });

  test("사용 내역 행은 주문 없이 학생 이름을 담는다 (CPN-02#4.25)", () => {
    const row = redemptionSchema.parse({
      id: 1,
      coupon_id: "c",
      order_id: null,
      user_id: "u",
      discount_amount: 0,
      created_at: "2026-12-14T00:00:00Z",
      voided_at: null,
      user: null,
      student_id: "s",
      student_name: "김학생",
    });
    expect(row.student_name).toBe("김학생");
    expect(redemptionSchema.shape).toHaveProperty("student_name");
  });
});
