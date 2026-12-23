// 쿠폰 계약의 발행 대상 영역(CPN-02#3).

import { z } from "zod";

type TargetInput = z.output<z.ZodObject<typeof couponTargetFields>>;

export const COUPON_GRANT_TYPES = ["auto", "granted"] as const;

/** 지정 발행의 발행 대상: 전체 고객, 특정 그룹(소속 여러 곳), 특정 고객(한 명). NULL 은 대상을 정하지 않는 쿠폰이다. */
export const COUPON_TARGET_TYPES = ["all", "group", "customer"] as const;

export const couponTargetFields = {
  tenant_id: z.uuid().nullable(),
  grant_type: z.enum(COUPON_GRANT_TYPES),
  grant_on_signup: z.boolean(),
  // 첫 주문 완료 조건(CPN-03#3). 보내지 않으면 DB 값을 그대로 둔다.
  grant_on_first_order: z.boolean().optional(),
  // 서비스 이용 30일 이후 조건(CPN-03#3.6). 보내지 않으면 DB 값을 그대로 둔다.
  grant_after_30_days: z.boolean().optional(),
  target_type: z.enum(COUPON_TARGET_TYPES).nullable().optional(),
  target_tenant_ids: z.array(z.uuid()).nullable().optional(),
  // 저장 요청에만 있다. DB 는 service_role 만 읽는 별도 표에 둔다.
  target_customer_id: z.uuid().nullable().optional(),
};

export const couponTargetRow = {
  // 단체 쿠폰 축. NULL 이면 소속 제한 없음.
  tenant_id: z.string().nullable(),
  grant_type: z.string(),
  grant_on_signup: z.boolean(),
  grant_on_first_order: z.boolean(),
  grant_after_30_days: z.boolean(),
  target_type: z.string().nullable(),
  target_tenant_ids: z.array(z.string()).nullable(),
};

/** 특정 그룹은 소속이 하나 이상, 특정 고객은 고객 한 명이 있어야 하고 다른 칸은 비어야 한다. 대상은 지정 발행에만 있다. */
export function isTargetValid(v: TargetInput) {
  const hasGroups = v.target_tenant_ids != null;
  if ((v.target_type === "group") !== hasGroups) return false;
  if (v.target_type === "group" && v.target_tenant_ids?.length === 0)
    return false;
  if ((v.target_type === "customer") !== (v.target_customer_id != null))
    return false;
  // 대상은 자동발급 조건(가입, 첫 주문, 30일 이후)과 함께 두지 않는다.
  return (
    v.target_type == null ||
    (v.grant_type === "granted" &&
      !v.grant_on_signup &&
      !v.grant_on_first_order &&
      !v.grant_after_30_days)
  );
}

export const TARGET_ISSUE = {
  path: ["target_type"],
  message: "발행 대상을 확인해 주세요.",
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
