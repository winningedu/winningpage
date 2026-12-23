import type {
  CouponScopeType,
  FoundGroup,
  FoundUser,
} from "@winning/shared/coupon/contract.js";

// 신규 등록/수정 폼 로컬 상태, NULLABLE_KEYS 필드는 `${key}_mode` 3상태 컨트롤과
// 짝을 이룬다(NullableField 참고). discount_amount 등 숫자 필드는 입력 중 빈 문자열도
// 거쳐가므로 number|string 유니온으로 원본 동작을 그대로 반영한다.
// 칸 이름별로, 그 칸 아래에 알릴 글이다.
export type CouponFormErrors<F extends CouponForm = CouponForm> = Partial<
  Record<keyof F, string>
>;

// 등록 화면의 설정 묶음 한 칸들이 받는 것.
export interface CouponSectionProps<F extends CouponForm = CouponForm> {
  errors: CouponFormErrors<F>;
  form: F;
  patch: (values: Partial<F>) => void;
}

// 자동발급 쿠폰 화면(CPN-03)의 폼. 빈 문자열은 아직 고르거나 넣지 않은 것이다.
export interface AutoCouponForm extends CouponForm {
  // 발행 대상(CPN-03#3).
  issue_condition: "signup" | "first_order" | "after_30_days";
  // 옛 6개월 설정을 고를 수 있는 쿠폰이면 true(CPN-03#7.8).
  has_legacy_expiry: boolean;
  // 사용 횟수: 제한(limit)과 제한 없음(none).
  use_limit: "" | "limit" | "none";
  use_count: string;
}

// 기관 공용 코드 한 줄. 한도가 빈 문자열이면 기관별 한도 없음이다.
export interface OrgCodeRowForm {
  tenant_id: string;
  code: string;
  max_redemptions: string;
}

export interface CouponForm {
  is_active: boolean;
  slug: string;
  code: string;
  // 코드 발행 쿠폰의 코드 모양(CPN-05#1). 무작위 코드(random)와 기관 공용 코드(org)이고,
  // 빈 문자열이면 고르지 않았거나 코드 발행 쿠폰이 아니다.
  code_shape: "" | "random" | "org";
  // 기관 공용 코드(org)일 때 기관별로 넣는 줄들(CPN-05#5). 다른 모양이면 쓰지 않는다.
  org_codes: OrgCodeRowForm[];
  title: string;
  // 혜택 종류(amount, rate). 비율 할인은 discount_rate 와 max_discount_amount, 금액 할인은 discount_amount 를 쓴다.
  discount_type: string;
  // 서비스 제공(discount_type 이 service)의 칸(CPN-02#4). 빈 문자열은 아직 고르거나 넣지 않은 것이다.
  service_program_key: string;
  service_sessions: string;
  // 이용기간: 받은 날부터 N개월(months)과 제한 없음(unlimited).
  service_period: "" | "months" | "unlimited";
  service_months: string;
  // 저장된 쿠폰이 서비스 제공이었다. 할인으로 바꿔 저장할 때 혜택 종류를 함께 보낸다.
  saved_service: boolean;
  discount_amount: number | string;
  discount_rate: number | string;
  // 비율 할인의 최대 할인 금액. 빈 문자열이면 넣지 않은 것(위 끝 없음)이다.
  max_discount_amount: number | string;
  min_amount: number | string;
  // 쿠폰 적용 범위(CPN-02#7). 고른 범위의 목록만 저장한다.
  scope_type: CouponScopeType;
  scope_category_keys: string[];
  scope_product_ids: string[];
  // 적용 제외 상품(CPN-02#8): 지정 안 함(none)과 상품 지정(pick).
  excluded_mode: "none" | "pick";
  excluded_product_ids: string[];
  // 지정 발행의 발행 대상(CPN-02#3). 빈 문자열이면 고르지 않았거나 대상을 두지 않는 쿠폰이다.
  target_type: "" | "all" | "group" | "customer";
  // 특정 그룹에서 고른 소속들. 다른 대상을 골라도 남겨 두고 저장할 때만 뺀다.
  target_groups: FoundGroup[];
  // 특정 고객에서 고른 한 명.
  target_customer: FoundUser | null;
  grant_type: string;
  grant_on_signup: boolean;
  // 사용 기한: 발급일부터 N일(days), 제한 없음(none), 옛 가입 쿠폰의 6개월(legacy).
  // 일반 폼은 새 가입 쿠폰에서만 고른다(CPN-03#7.8).
  expiry: "" | "days" | "none" | "legacy";
  valid_days: string;
  // 단체 쿠폰 축(2026-08-27 org_code > 2026-09-22 tenants FK). 드롭다운이
  // 담는 값은 tenants.id(uuid) 또는 빈 문자열(소속 없음)이다.
  tenant_id: string;
  // 사용 시작일(date). 빈 문자열이면 시작일 없음이다.
  valid_from: string;
  valid_until: string;
  valid_until_mode: string;
  max_uses_per_user: number | string;
  max_uses_per_user_mode: string;
  // 총 발행 수량. 빈 문자열이면 한도가 없다.
  max_redemptions: number | string;
}
