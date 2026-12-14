// 쿠폰 계약의 코드 발행 영역(CPN-05): 코드 모양과 기관 공용 코드.

import { z } from "zod";
import type { couponIssueFields } from "#shared/coupon/issue.js";
import type { couponTargetFields } from "#shared/coupon/target.js";

type CodeInput = z.output<
  z.ZodObject<
    typeof couponTargetFields &
      typeof couponIssueFields &
      typeof couponCodeFields & { code: z.ZodNullable<z.ZodString> }
  >
>;

/** 만드는 코드의 모양. random 은 한 번만 쓰는 무작위 코드 여러 장(CPN-05#2), org 는 기관마다 공용 코드 하나(CPN-05#5). NULL 은 코드 발행이 아닌 쿠폰이다. */
export const COUPON_CODE_SHAPES = ["random", "org"] as const;

/** 무작위 코드를 한 번에 만드는 상한. DB CHECK(coupons_random_quantity_check)와 같다. */
export const COUPON_RANDOM_CODE_MAX = 10000;

const ORG_LIMIT_MESSAGE = "기관별 한도는 1 이상의 정수로 넣어 주세요.";

/** 기관 공용 코드 한 줄: 기관, 코드, 기관별 한도(비우면 한도 없음, CPN-05#5.4). */
export const orgCodeSchema = z.strictObject({
  tenant_id: z.uuid("기관을 골라 주세요."),
  code: z.string().trim().min(1, "코드를 넣어 주세요."),
  max_redemptions: z
    .int(ORG_LIMIT_MESSAGE)
    .min(1, ORG_LIMIT_MESSAGE)
    .nullable(),
});

export const couponCodeFields = {
  // 보내지 않으면 DB 값을 그대로 둔다.
  code_shape: z.enum(COUPON_CODE_SHAPES).nullable().optional(),
  org_codes: z.array(orgCodeSchema).nullable().optional(),
};

export const couponCodeRow = {
  code_shape: z.string().nullable().optional(),
  org_codes: z.array(orgCodeSchema).nullable().optional(),
};

/** 코드 발행 쿠폰(무작위, 기관 공용)은 직접 정한 코드, 발행 대상, 자동발급 조건이 없는 조건형(auto)이다. 코드를 가진 사람이 쓴다. 기관 공용 코드는 기관을 org_codes 가 정하므로 기관 칸(tenant_id)도 쓰지 않는다. */
export function isRandomCodeOnly(v: CodeInput) {
  return (
    v.code_shape == null ||
    (v.code === null &&
      v.grant_type === "auto" &&
      v.target_type == null &&
      !v.grant_on_signup &&
      !v.grant_on_first_order &&
      !v.grant_after_30_days &&
      (v.code_shape !== "org" || v.tenant_id == null))
  );
}

export const CODE_SHAPE_ISSUE = {
  path: ["code_shape"],
  message: "코드 발행 쿠폰의 설정을 확인해 주세요.",
};

/** 무작위 코드는 총 발행 수량만큼 만들므로 등록할 때 수량이 있어야 한다(CPN-05#1.7). 임시저장은 비워도 된다. */
export function hasRandomQuantity(v: CodeInput) {
  if (v.code_shape !== "random" || v.is_draft === true) return true;
  const count = v.max_redemptions;
  return count !== null && count >= 1 && count <= COUPON_RANDOM_CODE_MAX;
}

export const RANDOM_QUANTITY_MESSAGE =
  "총 발행 수량은 1부터 10000까지 넣어 주세요.";

// zod 는 refine 에 준 객체의 message 를 error 로 바꾸므로 화면은 위 문구 상수를 쓴다.
export const RANDOM_QUANTITY_ISSUE = {
  path: ["max_redemptions"],
  message: RANDOM_QUANTITY_MESSAGE,
};

/** 기관 공용 코드(CPN-05#5.6). 등록은 기관을 한 곳 이상, 같은 기관과 코드는 한 번씩만, 기관별 한도는 총 발행 수량 이하여야 한다. 임시저장은 틀려도 둔다. */
export function checkOrgCodes(v: CodeInput, ctx: z.RefinementCtx) {
  const rows = v.org_codes ?? [];
  if (v.code_shape !== "org") {
    if (rows.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["org_codes"],
        message:
          "기관 공용 코드는 코드 모양이 기관 공용 코드일 때만 쓸 수 있어요.",
      });
    }
    return;
  }
  if (v.is_draft === true) return;
  if (rows.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["org_codes"],
      message: "기관과 공용 코드를 한 곳 이상 넣어 주세요.",
    });
    return;
  }
  const tenants = new Set<string>();
  const codes = new Set<string>();
  rows.forEach((row, index) => {
    if (tenants.has(row.tenant_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["org_codes", index, "tenant_id"],
        message: "같은 기관을 두 번 넣을 수 없어요.",
      });
    }
    tenants.add(row.tenant_id);
    const code = row.code.toUpperCase();
    if (codes.has(code)) {
      ctx.addIssue({
        code: "custom",
        path: ["org_codes", index, "code"],
        message: "같은 코드를 두 번 넣을 수 없어요.",
      });
    }
    codes.add(code);
    const total = v.max_redemptions;
    if (
      row.max_redemptions !== null &&
      total !== null &&
      total !== undefined &&
      row.max_redemptions > total
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["org_codes", index, "max_redemptions"],
        message: `기관별 한도는 총 발행 수량(${total})보다 클 수 없어요.`,
      });
    }
  });
}
