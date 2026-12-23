// 쿠폰 계약의 서비스 제공 영역(CPN-02#4): 결제 없이 고른 서비스의 이용권을 준다.

import { z } from "zod";
import type { couponBenefitFields } from "#shared/coupon/benefit.js";
import type { couponCodeFields } from "#shared/coupon/code.js";
import type { couponScopeFields } from "#shared/coupon/scope.js";

type ServiceInput = z.output<
  z.ZodObject<
    typeof couponBenefitFields &
      typeof couponScopeFields &
      typeof couponCodeFields &
      typeof couponServiceFields
  >
>;

/** 혜택 종류의 큰 갈래. service 면 할인 칸을 쓰지 않는다. */
export const COUPON_BENEFIT_TYPES = ["discount", "service"] as const;

/** 서비스이용횟수조정과 같은 여섯 서비스. periodOnly 는 회차 없이 기간으로만 준다. */
export const SERVICE_COUPON_PROGRAMS = [
  { key: "diagnose", label: "학습진단", periodOnly: false },
  { key: "target", label: "목표관리", periodOnly: true },
  { key: "growth", label: "성장설계", periodOnly: false },
  { key: "suhaeng", label: "수행평가", periodOnly: false },
  { key: "inquiry", label: "심화탐구", periodOnly: false },
  { key: "selfeval", label: "자기평가", periodOnly: false },
] as const;

const SERVICE_PROGRAM_KEYS = SERVICE_COUPON_PROGRAMS.map((p) => p.key);

export const couponServiceFields = {
  // 보내지 않으면 DB 값을 그대로 둔다.
  benefit_type: z.enum(COUPON_BENEFIT_TYPES).optional(),
  service_program_key: z.enum(SERVICE_PROGRAM_KEYS).nullable().optional(),
  service_sessions: z.int().min(1).nullable().optional(),
  service_months: z.int().min(1).nullable().optional(),
};

export const couponServiceRow = {
  benefit_type: z.string().optional(),
  service_program_key: z.string().nullable().optional(),
  service_sessions: z.number().nullable().optional(),
  service_months: z.number().nullable().optional(),
};

/** DB CHECK(coupons_benefit_check)와 같은 규칙. */
export function checkServiceBenefit(v: ServiceInput, ctx: z.RefinementCtx) {
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message });
  const hasServiceValue =
    v.service_program_key != null ||
    v.service_sessions != null ||
    v.service_months != null;
  if (v.benefit_type !== "service") {
    if (hasServiceValue) {
      issue("benefit_type", "할인 쿠폰에는 서비스 칸을 쓰지 않아요.");
    }
    return;
  }
  const hasPaymentValue =
    v.discount_type !== "amount" ||
    v.discount_amount !== null ||
    v.discount_rate !== null ||
    v.max_discount_amount !== null ||
    v.min_amount !== 0 ||
    (v.scope_type ?? "all") !== "all" ||
    Boolean(v.scope_category_keys?.length) ||
    Boolean(v.scope_product_ids?.length) ||
    Boolean(v.excluded_product_ids?.length);
  if (hasPaymentValue) {
    issue("benefit_type", "서비스 제공 쿠폰에는 결제 칸을 쓰지 않아요.");
  }
  // 기관 공용 코드를 서비스 제공으로 만들지는 정해지지 않았다.
  if (v.code_shape === "org") {
    issue("code_shape", "서비스 제공은 기관 공용 코드로 만들 수 없어요.");
  }
  const program = SERVICE_COUPON_PROGRAMS.find(
    (p) => p.key === v.service_program_key,
  );
  if (!program) {
    issue("service_program_key", "제공할 서비스를 골라 주세요.");
    return;
  }
  if (program.periodOnly) {
    if (v.service_sessions != null) {
      issue("service_sessions", "목표관리는 이용기간으로만 제공해요.");
    } else if (v.service_months == null) {
      issue("service_months", "목표관리는 이용기간이 필요해요.");
    }
  } else if (v.service_sessions == null) {
    issue("service_sessions", "횟수를 넣어 주세요.");
  }
}
