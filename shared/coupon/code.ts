// 쿠폰 계약의 코드 발행 영역(CPN-05): 코드 모양.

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

/** 만드는 코드의 모양. random 은 한 번만 쓰는 무작위 코드 여러 장(CPN-05#2). NULL 은 코드 발행이 아닌 쿠폰이다. */
export const COUPON_CODE_SHAPES = ["random"] as const;

/** 무작위 코드를 한 번에 만드는 상한. DB CHECK(coupons_random_quantity_check)와 같다. */
export const COUPON_RANDOM_CODE_MAX = 10000;

export const couponCodeFields = {
  // 보내지 않으면 DB 값을 그대로 둔다.
  code_shape: z.enum(COUPON_CODE_SHAPES).nullable().optional(),
};

export const couponCodeRow = {
  code_shape: z.string().nullable().optional(),
};

/** 무작위 코드 쿠폰은 직접 정한 코드, 발행 대상, 자동발급 조건이 없는 조건형(auto)이다. 코드를 가진 사람이 쓴다. */
export function isRandomCodeOnly(v: CodeInput) {
  return (
    v.code_shape !== "random" ||
    (v.code === null &&
      v.grant_type === "auto" &&
      v.target_type == null &&
      !v.grant_on_signup &&
      !v.grant_on_first_order)
  );
}

export const CODE_SHAPE_ISSUE = {
  path: ["code_shape"],
  message: "무작위 코드 쿠폰의 설정을 확인해 주세요.",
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
