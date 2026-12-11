// 쿠폰 계약의 발행 대상 영역(CPN-02#3).

import { z } from "zod";

export const COUPON_GRANT_TYPES = ["auto", "granted"] as const;

export const couponTargetFields = {
  tenant_id: z.uuid().nullable(),
  grant_type: z.enum(COUPON_GRANT_TYPES),
  grant_on_signup: z.boolean(),
  // 첫 주문 완료 조건(CPN-03#3). 보내지 않으면 DB 값을 그대로 둔다.
  grant_on_first_order: z.boolean().optional(),
};

export const couponTargetRow = {
  // 단체 쿠폰 축. NULL 이면 소속 제한 없음.
  tenant_id: z.string().nullable(),
  grant_type: z.string(),
  grant_on_signup: z.boolean(),
  grant_on_first_order: z.boolean(),
};

/** 소속 쿠폰은 조건형(auto)에만 얹는다. 발급형은 coupon_grants 로 대상을 따로 정한다(화면 form.ts 와 같은 규칙). */
export function isTenantAllowed(v: {
  tenant_id: string | null;
  grant_type: (typeof COUPON_GRANT_TYPES)[number];
}) {
  return !(v.tenant_id !== null && v.grant_type === "granted");
}

export const TENANT_ISSUE = {
  path: ["tenant_id"],
  message: "소속 쿠폰은 조건형만 쓸 수 있어요.",
};
