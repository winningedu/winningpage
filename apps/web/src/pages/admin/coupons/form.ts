// 쿠폰 등록과 수정 폼 상태와 변환. 입력 검사는 화면에서 먼저 하고 서버 CHECK 는 마지막 방어선이다.

import {
  COUPON_RANDOM_CODE_MAX,
  RANDOM_QUANTITY_MESSAGE,
} from "@winning/shared/coupon/code.js";
import type {
  CouponDetail,
  CouponSaveInput,
} from "@winning/shared/coupon/contract.js";
import {
  SCOPE_CATEGORY_MESSAGE,
  SCOPE_PRODUCT_MESSAGE,
} from "@winning/shared/coupon/scope.js";
import { SERVICE_COUPON_PROGRAMS } from "@winning/shared/coupon/service.js";
import type { CouponRow } from "@/pages/admin/coupons/api";
import {
  DISCOUNT_TYPES,
  FIELD_LABEL,
  GRANT_TYPES,
  ORG_CODES_EMPTY_TEXT,
  ORG_CODES_INVALID_TEXT,
  QUANTITY_ERROR_TEXT,
  UNSUPPORTED_TEXT,
} from "@/pages/admin/coupons/copy";
import type {
  AutoCouponForm,
  CouponForm,
  CouponFormErrors,
} from "@/pages/admin/coupons/types.js";

// 기관 공용 코드 한 줄 아래에 알릴 글.
interface OrgRowErrors {
  tenant_id?: string;
  code?: string;
  max_redemptions?: string;
}

// 신규 등록/수정 폼 로컬 상태, NULLABLE_KEYS 3필드는 `${key}_mode` 3상태 컨트롤과
// 짝을 이룬다(NullableField 참고). discount_amount 등 숫자 필드는 입력 중 빈 문자열도
// 거쳐가므로 number|string 유니온으로 원본 동작을 그대로 반영한다.
export const FORM_KEYS: (keyof CouponForm)[] = [
  "is_active",
  "slug",
  "code",
  "tenant_id",
  "title",
  "discount_type",
  "discount_rate",
  "discount_amount",
  "max_discount_amount",
  "min_amount",
  "valid_from",
  "valid_until",
  "max_uses_per_user",
  "max_redemptions",
  "grant_type",
  "grant_on_signup",
];

// 무제한을 라디오로 고르는 2개 필드. 3상태다:
//   '' = 미선택(신규 등록의 기본값, 저장이 막힌다)
//   'unlimited' = NULL 을 명시적으로 선택
//   'value' = 값 입력
// max_uses_per_user 를 비운 채 저장되면 다시 무제한 쿠폰이 되므로(이 화면이
// 없애려는 결함 ①) "무제한" 을 고르려면 반드시 골라야 한다. valid_until 도 같은 컨트롤을 쓴다.
// 총 발행 수량은 비우면 한도가 없는 칸 하나다(CPN-01#9).
export const NULLABLE_KEYS: (keyof CouponForm)[] = [
  "valid_until",
  "max_uses_per_user",
];

const GIFT_CODE_CHARSET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const GIFT_CODE_GROUP_LENGTH = 4;
export function generateGiftCode(): string {
  const bytes = new Uint8Array(GIFT_CODE_GROUP_LENGTH * 2);
  crypto.getRandomValues(bytes);
  const chars = Array.from(
    bytes,
    (b) => GIFT_CODE_CHARSET[b % GIFT_CODE_CHARSET.length],
  );
  const first = chars.slice(0, GIFT_CODE_GROUP_LENGTH).join("");
  const second = chars.slice(GIFT_CODE_GROUP_LENGTH).join("");
  return `WIN-${first}-${second}`;
}

export function emptyForm(): CouponForm {
  return {
    is_active: true,
    slug: "",
    code: "",
    code_shape: "",
    org_codes: [],
    tenant_id: "",
    title: "",
    // 지금까지 쿠폰은 모두 금액 할인이라 금액 할인으로 연다.
    discount_type: "amount",
    service_program_key: "",
    service_sessions: "",
    service_period: "",
    service_months: "",
    saved_service: false,
    discount_amount: "",
    discount_rate: "",
    max_discount_amount: "",
    min_amount: 0,
    scope_type: "all",
    scope_category_keys: [],
    scope_product_ids: [],
    excluded_mode: "none",
    excluded_product_ids: [],
    target_type: "",
    target_groups: [],
    target_customer: null,
    // DB DEFAULT 와 같은 값으로 시작한다(sql/55 0-e절), 신규 쿠폰은
    // 조건형이 기본이고, 발급형은 명시적으로 골라야 한다.
    grant_type: "auto",
    grant_on_signup: false,
    expiry: "",
    valid_days: "",
    valid_from: "",
    valid_until: "",
    valid_until_mode: "",
    max_uses_per_user: "",
    // grant_type 기본값 'auto' 의 파생값과 일치시킨다(sql/70
    // coupons_cap_derived_from_grant_type_check, 조건형은 1인당 사용 횟수
    // 무제한이어야 한다). NullableField 가 이 필드를 항상 disabled 로 잠가
    // 화면에서 라디오를 눌러 고칠 수 없으므로, 여기를 ''(미선택)으로 두면
    // validateForm 이 매번 막아 신규 등록 기본 경로가 원천 봉쇄된다
    // (2026-08-12, 리뷰 BLOCK 수정).
    max_uses_per_user_mode: "unlimited",
    max_redemptions: "",
  };
}

// 지정 발행 쿠폰 등록(CPN-02)의 처음 값. 고객 한 사람이 한 번 쓰는 발급형이다.
// 쿠폰 키는 화면에 칸이 없어 만들 때 한 번 정한다. 같은 폼을 다시 보내면 키 중복으로 막혀 두 장이 생기지 않는다.
export function designatedForm(): CouponForm {
  return {
    ...emptyForm(),
    slug: crypto.randomUUID(),
    min_amount: "",
    target_type: "all",
    grant_type: "granted",
    max_uses_per_user_mode: "value",
    max_uses_per_user: 1,
  };
}

// 코드 발행 쿠폰 등록(CPN-05)의 처음 값. 발행 대상이 없고 사용 횟수는 코드가 정한다.
// 코드 모양은 둘 중 하나를 골라야 해서 비운 채로 연다.
export function codeForm(): CouponForm {
  return {
    ...designatedForm(),
    target_type: "",
    grant_type: "auto",
    max_uses_per_user_mode: "unlimited",
    max_uses_per_user: "",
  };
}

// 자동발급 쿠폰 등록(CPN-03)의 처음 값. 사용 기한의 처음 값은 정해지지 않아 고르지 않은 채로 연다.
export function autoForm(): AutoCouponForm {
  return {
    ...designatedForm(),
    issue_condition: "signup",
    // 자동발급은 발행 대상 대신 발행 조건을 고른다(CPN-03#3).
    target_type: "",
    has_legacy_expiry: false,
    use_limit: "",
    use_count: "",
  };
}

/** 조건을 채우면 저절로 들어가는 자동발급 쿠폰이면 true. */
export function isAutoIssued(row: CouponRow) {
  return (
    row.grant_on_signup || row.grant_on_first_order || row.grant_after_30_days
  );
}

// 일수와 제한 없음이 모두 없는 가입 쿠폰은 옛 6개월 설정이고(CPN-03#7.8),
// 다른 조건의 쿠폰은 사용 기한을 고른 적이 없어 다시 고르게 한다. 횟수는 제한만 저장된다.
export function rowToAutoForm(row: CouponRow): AutoCouponForm {
  const isLegacy =
    row.grant_on_signup && row.valid_days === null && !row.no_expiry;
  const withoutDays = isLegacy ? "legacy" : "";
  const unchosen = row.no_expiry ? "none" : withoutDays;
  return {
    ...rowToForm(row),
    issue_condition: issueConditionOf(row),
    has_legacy_expiry: isLegacy,
    expiry: row.valid_days === null ? unchosen : "days",
    valid_days: row.valid_days === null ? "" : String(row.valid_days),
    use_limit: "limit",
    use_count: String(row.max_uses_per_user),
  };
}

function issueConditionOf(row: CouponRow) {
  if (row.grant_on_first_order) return "first_order";
  if (row.grant_after_30_days) return "after_30_days";
  return "signup";
}

// 지정 발행 화면은 종료일을 비우면 없는 것이다. 임시저장한 쿠폰은 쓸 수 없게 꺼 둔다.
export function designatedPayload(
  form: CouponForm,
  isDraft: boolean,
): CouponSaveInput {
  return {
    ...formToPayload({
      ...form,
      valid_until_mode: form.valid_until === "" ? "unlimited" : "value",
    }),
    ...targetPayload(form),
    is_active: !isDraft,
    is_draft: isDraft,
  };
}

// 발행 대상은 지정 발행 쿠폰만 보낸다. 서버는 대상 종류에 맞지 않는 칸을 받지 않아 나머지는 null 이다.
function targetPayload(form: CouponForm) {
  if (form.target_type === "") return {};
  return {
    target_type: form.target_type,
    target_tenant_ids:
      form.target_type === "group"
        ? form.target_groups.map((group) => group.id)
        : null,
    target_customer_id:
      form.target_type === "customer"
        ? (form.target_customer?.id ?? null)
        : null,
  };
}

// 자동발급 쿠폰은 고른 조건을 채우면 발급하고 정해진 사용 기간을 두지 않는다(CPN-03#7).
export function autoPayload(
  form: AutoCouponForm,
  isDraft: boolean,
): CouponSaveInput {
  return {
    ...designatedPayload(
      {
        ...form,
        grant_on_signup: form.issue_condition === "signup",
        valid_from: "",
        valid_until: "",
      },
      isDraft,
    ),
    grant_on_first_order: form.issue_condition === "first_order",
    grant_after_30_days: form.issue_condition === "after_30_days",
    valid_days: form.expiry === "days" ? Number(form.valid_days) : null,
    no_expiry: form.expiry === "none",
  };
}

function isPositiveInteger(value: string) {
  const count = Number(value);
  return Number.isInteger(count) && count >= 1;
}

export function isPeriodOnlyService(programKey: string) {
  return SERVICE_COUPON_PROGRAMS.some(
    (program) => program.key === programKey && program.periodOnly,
  );
}

// 서비스 제공 칸(CPN-02#4). 목표관리는 횟수 없이 이용기간(개월)이 필수다.
function serviceErrors(form: CouponForm): CouponFormErrors {
  const errors: CouponFormErrors = {};
  if (form.service_program_key === "") {
    errors.service_program_key = "제공할 서비스 항목을 입력해주세요.";
    return errors;
  }
  const periodOnly = isPeriodOnlyService(form.service_program_key);
  if (!periodOnly && !isPositiveInteger(form.service_sessions))
    errors.service_sessions = "횟수 항목을 입력해주세요.";
  const unlimited = !periodOnly && form.service_period === "unlimited";
  if (!unlimited && !isPositiveInteger(form.service_months))
    errors.service_months = "이용기간 항목을 입력해주세요.";
  return errors;
}

// 서비스 제공 쿠폰은 결제에 쓰는 칸을 저장하지 않는다(CPN-02#4).
function servicePayload(form: CouponForm) {
  const periodOnly = isPeriodOnlyService(form.service_program_key);
  return {
    benefit_type: "service",
    service_program_key: form.service_program_key,
    service_sessions: periodOnly ? null : Number(form.service_sessions),
    service_months:
      !periodOnly && form.service_period === "unlimited"
        ? null
        : Number(form.service_months),
    discount_type: "amount",
    discount_amount: null,
    discount_rate: null,
    max_discount_amount: null,
    min_amount: 0,
    scope_type: "all",
    scope_category_keys: [],
    scope_product_ids: [],
    excluded_product_ids: [],
  };
}

function benefitPayload(form: CouponForm) {
  if (form.discount_type === "service") return servicePayload(form);
  if (!form.saved_service) return {};
  return {
    benefit_type: "discount",
    service_program_key: null,
    service_sessions: null,
    service_months: null,
  };
}

// 총 발행 수량은 비우거나(무제한) 1 이상의 정수다(CPN-01#9).
function isQuantity(value: number | string) {
  const count = Number(value);
  return value === "" || (Number.isInteger(count) && count >= 1);
}

// 지정 발행 화면에서 등록과 임시저장을 막는 칸과 그 칸 아래에 알릴 글(CPN-02#10).
export function designatedErrors(form: CouponForm): CouponFormErrors {
  const errors = settingErrors(form);

  // 발행 대상은 필수이고, 고른 대상이 있어야 한다.
  if (form.target_type === "")
    errors.target_type = "발행 대상 항목을 입력해주세요.";
  if (form.target_type === "group" && form.target_groups.length === 0)
    errors.target_groups = "특정 그룹 항목을 입력해주세요.";
  if (form.target_type === "customer" && form.target_customer === null)
    errors.target_customer = "특정 고객 항목을 입력해주세요.";

  return errors;
}

// 코드 발행 쿠폰 화면에서 등록과 임시저장을 막는 칸과 그 칸 아래에 알릴 글(CPN-05#1).
export function codeErrors(
  form: CouponForm,
  isDraft: boolean,
): CouponFormErrors {
  const errors = settingErrors(form);

  if (form.code_shape === "")
    errors.code_shape = "코드 모양 항목을 입력해주세요.";
  // 기관 공용 코드를 서비스 제공으로 만들지는 정해지지 않았다.
  else if (form.code_shape === "org" && form.discount_type === "service")
    errors.code_shape = "서비스 제공은 기관 공용 코드로 만들 수 없어요.";
  // 기관 공용 코드(CPN-05#5)는 기관별 줄을 검사한다. 임시저장은 비워도 된다.
  else if (form.code_shape === "org") {
    if (!isDraft) {
      if (form.org_codes.length === 0) errors.org_codes = ORG_CODES_EMPTY_TEXT;
      else if (orgRowErrors(form).some((row) => Object.keys(row).length > 0))
        errors.org_codes = ORG_CODES_INVALID_TEXT;
    }
  }
  // 등록하면 총 발행 수량만큼 코드를 만들어 수량이 있어야 한다. 임시저장은 비워도 된다.
  else if (!isDraft && !errors.max_redemptions) {
    const count = Number(form.max_redemptions);
    if (form.max_redemptions === "" || count > COUPON_RANDOM_CODE_MAX)
      errors.max_redemptions = RANDOM_QUANTITY_MESSAGE;
  }

  return errors;
}

// 기관 공용 코드 줄마다 그 줄 아래에 알릴 글(CPN-05#5.6). 줄 순서와 같다.
export function orgRowErrors(form: CouponForm): OrgRowErrors[] {
  const total =
    form.max_redemptions === "" ? null : Number(form.max_redemptions);
  const seenTenants = new Set<string>();
  const seenCodes = new Set<string>();
  return form.org_codes.map((row) => {
    const errors: OrgRowErrors = {};
    const code = row.code.trim().toUpperCase();
    const limit = row.max_redemptions.trim();
    if (row.tenant_id === "") errors.tenant_id = "기관을 골라 주세요.";
    else if (seenTenants.has(row.tenant_id))
      errors.tenant_id = "같은 기관을 두 번 넣을 수 없어요.";
    if (code === "") errors.code = "코드를 넣어 주세요.";
    else if (seenCodes.has(code))
      errors.code = "같은 코드를 두 번 넣을 수 없어요.";
    if (limit !== "") {
      const count = Number(limit);
      if (!Number.isInteger(count) || count < 1)
        errors.max_redemptions = "기관별 한도는 1 이상의 정수로 넣어 주세요.";
      else if (total !== null && count > total)
        errors.max_redemptions = `기관별 한도는 총 발행 수량(${total})보다 클 수 없어요.`;
    }
    seenTenants.add(row.tenant_id);
    seenCodes.add(code);
    return errors;
  });
}

// 지정 발행과 자동발급이 함께 쓰는 칸의 검사.
function settingErrors(form: CouponForm): CouponFormErrors {
  const errors: CouponFormErrors =
    form.discount_type === "service"
      ? serviceErrors(form)
      : discountErrors(form);

  if (form.title.trim() === "") errors.title = "쿠폰명 항목을 입력해주세요.";
  // 두 날짜 모두 YYYY-MM-DD 라 글자 비교가 날짜 비교다.
  if (form.valid_until !== "" && form.valid_from > form.valid_until)
    errors.valid_until = "종료일은 시작일과 같거나 뒤여야 해요";
  if (!isQuantity(form.max_redemptions))
    errors.max_redemptions = QUANTITY_ERROR_TEXT;

  return errors;
}

// 할인 쿠폰이 결제에 쓰는 칸의 검사.
function discountErrors(form: CouponForm): CouponFormErrors {
  const errors: CouponFormErrors = {};
  const amountKey =
    form.discount_type === "rate" ? "discount_rate" : "discount_amount";

  if (form[amountKey] === "")
    errors[amountKey] = `${FIELD_LABEL[amountKey]} 항목을 입력해주세요.`;
  // 범위는 DB CHECK(coupons_discount_size_check)와 같다(CPN-02#5).
  else if (amountKey === "discount_rate") {
    if (Number(form.discount_rate) < 1 || Number(form.discount_rate) > 99)
      errors.discount_rate = "할인 비율은 1부터 99까지 넣어 주세요.";
  } else if (Number(form.discount_amount) < 1)
    errors.discount_amount = "할인 금액은 1원 이상이어야 해요.";
  if (
    amountKey === "discount_rate" &&
    form.max_discount_amount !== "" &&
    Number(form.max_discount_amount) < 1
  )
    errors.max_discount_amount = "최대 할인 금액은 1원 이상이어야 해요.";
  if (form.scope_type === "category" && form.scope_category_keys.length === 0)
    errors.scope_category_keys = SCOPE_CATEGORY_MESSAGE;
  if (form.scope_type === "product" && form.scope_product_ids.length === 0)
    errors.scope_product_ids = SCOPE_PRODUCT_MESSAGE;
  if (form.excluded_mode === "pick" && form.excluded_product_ids.length === 0)
    errors.excluded_product_ids = SCOPE_PRODUCT_MESSAGE;

  return errors;
}

// 고른 사용 기한의 문제. 없으면 null 이다.
function expiryError(form: CouponForm): string | null {
  if (form.expiry === "") return "사용 기한 항목을 입력해주세요.";
  if (form.expiry !== "days") return null;
  // 범위는 DB CHECK(coupons_valid_days_check)와 같다.
  const days = Number(form.valid_days);
  if (form.valid_days === "") return "사용 기한 항목을 입력해주세요.";
  if (days < 1 || days > 36500)
    return "사용 기한은 1일부터 36500일까지 넣어 주세요.";
  return null;
}

// 사용 횟수로 지금 저장할 수 있는 것은 1회뿐이다. 발급 쿠폰의 사용 횟수는 DB CHECK(coupons_cap_derived_from_grant_type_check)가 1로 정한다.
export function autoErrors(
  form: AutoCouponForm,
): CouponFormErrors<AutoCouponForm> {
  const errors: CouponFormErrors<AutoCouponForm> = settingErrors(form);

  // 옛 설정은 가입 쿠폰에서만 남길 수 있다.
  const isLegacyDropped =
    form.expiry === "legacy" && form.issue_condition !== "signup";
  const expiry = isLegacyDropped
    ? "사용 기한 항목을 입력해주세요."
    : expiryError(form);
  if (expiry) errors.expiry = expiry;

  // 서비스 제공 쿠폰은 사용 횟수를 쓰지 않는다(CPN-03#8).
  if (form.discount_type === "service") return errors;

  if (
    form.use_limit === "" ||
    (form.use_limit === "limit" && form.use_count === "")
  )
    errors.use_limit = "사용 횟수 항목을 입력해주세요.";
  else if (form.use_limit === "none" || Number(form.use_count) !== 1)
    errors.use_limit = UNSUPPORTED_TEXT;

  return errors;
}

export function rowToForm(row: CouponDetail): CouponForm {
  const form = { ...emptyForm() };

  form.is_active = row.is_active !== false;
  form.slug = row.slug ?? "";
  form.code = row.code ?? "";
  form.code_shape =
    row.code_shape === "random" || row.code_shape === "org"
      ? row.code_shape
      : "";
  form.org_codes = (row.org_codes ?? []).map((entry) => ({
    tenant_id: entry.tenant_id,
    code: entry.code,
    max_redemptions: entry.max_redemptions?.toString() ?? "",
  }));
  form.tenant_id = row.tenant_id ?? "";
  form.title = row.title ?? "";
  const isService = row.benefit_type === "service";
  form.discount_type = isService ? "service" : row.discount_type;
  form.saved_service = isService;
  if (isService) {
    form.service_program_key = row.service_program_key ?? "";
    form.service_sessions = row.service_sessions?.toString() ?? "";
    form.service_period = row.service_months == null ? "unlimited" : "months";
    form.service_months = row.service_months?.toString() ?? "";
  }
  form.discount_amount = row.discount_amount ?? "";
  form.discount_rate = row.discount_rate ?? "";
  form.max_discount_amount = row.max_discount_amount ?? "";
  form.min_amount = row.min_amount ?? 0;
  form.scope_type = row.scope_type;
  form.scope_category_keys = row.scope_category_keys;
  form.scope_product_ids = row.scope_product_ids;
  form.excluded_mode = row.excluded_product_ids.length > 0 ? "pick" : "none";
  form.excluded_product_ids = row.excluded_product_ids;
  // 알 수 없는 값이 오면 조건형으로 떨어뜨리지 않고 원본을 그대로 들고 있다가
  // 저장 시 validateForm 이 막는다, 화면이 조용히 값을 바꿔 저장하면
  // "열어보기만 했는데 정책이 바뀌는" 사고가 된다.
  form.grant_type = row.grant_type ?? "auto";
  form.grant_on_signup = row.grant_on_signup === true;
  form.target_type = (row.target_type ?? "") as CouponForm["target_type"];
  form.target_groups = row.target_groups ?? [];
  form.target_customer = row.target_customer ?? null;
  form.valid_from = row.valid_from ?? "";
  form.max_redemptions = row.max_redemptions ?? "";

  // NULLABLE_KEYS 필드는 `${key}_mode` 라는 별도 필드명으로 확장 접근한다 ,
  // CouponForm에 이름이 정적으로 존재하지만 여기선 동적으로 조합하므로 로컬
  // Record 캐스트로 인덱싱한다(진짜 동적 키 접근 지점).
  const dynamicForm = form as unknown as Record<string, unknown>;
  for (const key of NULLABLE_KEYS) {
    const value = row[key as string];
    dynamicForm[`${key}_mode`] =
      value === null || value === undefined ? "unlimited" : "value";
    dynamicForm[key as string] =
      value === null || value === undefined ? "" : value;
  }

  return form;
}

// 원본에 정한 기한. 옛 6개월 설정은 새 쿠폰에 옮기지 않는다(CPN-03#7.8).
function copiedExpiry(row: CouponRow): CouponForm["expiry"] {
  if (row.valid_days !== null) return "days";
  return row.no_expiry ? "none" : "";
}

// 복제(CPN-01#15)는 원본 값으로 채운 새 등록 폼이다. 복사하는 값이 정해지지 않아(CPN-Q15)
// 쿠폰마다 하나인 쿠폰 키와 코드만 비우고, 판매 상태는 새 쿠폰 값으로 시작한다.
export function rowToCopyForm(row: CouponRow): CouponForm {
  const { slug, code, is_active } = emptyForm();
  return {
    ...rowToForm(row),
    slug,
    code,
    is_active,
    expiry: copiedExpiry(row),
    valid_days: row.valid_days?.toString() ?? "",
  };
}

// 가입 쿠폰은 받은 고객마다 발급일부터 기한을 세어 정해진 종료일이 없다(CPN-03#7.7).
export function isSignupCoupon(form: CouponForm) {
  return form.grant_type === "granted" && form.grant_on_signup === true;
}

export function formToPayload(form: CouponForm): CouponSaveInput {
  // NULLABLE_KEYS 를 동적 키로 채우기 전까지는 내부적으로 Record로
  // 조립한다, 루프가 끝나면 slug/title/discount_amount 등 필수 필드까지
  // 전부 채워진 CouponInsert(=CouponUpdate와 키가 같다) 형태가 되므로 반환
  // 직전에 한 번만 좁힌다(동적 키 조립이라 정적으로 좁힐 수 없다).
  const isRate = form.discount_type === "rate";
  const payload: Record<string, unknown> = {
    slug: String(form.slug ?? "").trim(),
    // code 는 UNIQUE 인데 NULL 은 다중 허용이다, 빈 문자열로 저장하면 두 번째
    // 코드 없는 쿠폰이 23505 로 막힌다. 반드시 NULL 로 정규화한다.
    code: String(form.code ?? "").trim() || null,
    // 무작위 코드 모양만 보낸다. 없으면 서버가 저장된 값을 그대로 둔다. 복제와 지금의 수정 폼도 모양을 잃지 않는다.
    ...(form.code_shape === "random" && { code_shape: form.code_shape }),
    ...(form.code_shape === "org" && {
      code_shape: form.code_shape,
      org_codes: form.org_codes.map((entry) => ({
        tenant_id: entry.tenant_id,
        code: entry.code.trim(),
        max_redemptions:
          entry.max_redemptions.trim() === ""
            ? null
            : Number(entry.max_redemptions),
      })),
    }),
    // 드롭다운이 tenants.id(uuid) 를 직접 담으므로 정규화가 필요 없다 ,
    // org_code 시절의 upper(trim()) 대칭 처리(coupons_org_code_normalized_check)는
    // tenant_id 전환과 함께 사라진다.
    tenant_id: form.tenant_id || null,
    title: String(form.title ?? "").trim(),
    // 종류에 맞지 않는 칸은 null 로 보낸다(coupons_discount_size_check).
    discount_type: form.discount_type,
    discount_amount: isRate ? null : Number(form.discount_amount),
    discount_rate: isRate ? Number(form.discount_rate) : null,
    max_discount_amount:
      isRate && String(form.max_discount_amount) !== ""
        ? Number(form.max_discount_amount)
        : null,
    min_amount: Number(form.min_amount),
    scope_type: form.scope_type,
    scope_category_keys:
      form.scope_type === "category" ? form.scope_category_keys : [],
    scope_product_ids:
      form.scope_type === "product" ? form.scope_product_ids : [],
    excluded_product_ids:
      form.excluded_mode === "pick" ? form.excluded_product_ids : [],
    is_active: form.is_active === true,
    stackable: false,
    grant_type: form.grant_type,
    // coupons_grant_on_signup_check 가 "granted 가 아니면 켤 수 없다" 를
    // 강제한다, 폼이 이미 비활성화하지만, 라디오를 되돌린 직후의 잔여값이
    // 그대로 전송돼 23514 원문이 노출되는 걸 여기서도 막는다.
    grant_on_signup: isSignupCoupon(form),
    // 사용 시작일은 고르지 않으면 시작일 없음(NULL)이다.
    valid_from: form.valid_from || null,
    max_redemptions:
      form.max_redemptions === "" ? null : Number(form.max_redemptions),
  };

  const dynamicForm = form as unknown as Record<string, unknown>;
  for (const key of NULLABLE_KEYS) {
    if (dynamicForm[`${key}_mode`] === "unlimited") {
      payload[key as string] = null;
      continue;
    }
    payload[key as string] =
      key === "valid_until" ? dynamicForm[key] : Number(dynamicForm[key]);
  }
  if (isSignupCoupon(form)) {
    payload.valid_until = null;
    // 고르지 않은 수정은 보내지 않아 DB 값이 남는다.
    if (form.expiry !== "") {
      payload.valid_days =
        form.expiry === "days" ? Number(form.valid_days) : null;
      payload.no_expiry = form.expiry === "none";
    }
  }

  return { ...payload, ...benefitPayload(form) } as unknown as CouponSaveInput;
}

// 혜택 종류에 따라 보이는 칸. 비율 할인은 할인 비율과 최대 할인 금액, 금액 할인은 할인 금액이다.
export function isFieldShown(form: CouponForm, key: keyof CouponForm) {
  if (
    form.discount_type === "service" &&
    (key === "discount_amount" ||
      key === "discount_rate" ||
      key === "max_discount_amount" ||
      key === "min_amount")
  )
    return false;
  if (key === "discount_amount") return form.discount_type !== "rate";
  if (key === "discount_rate" || key === "max_discount_amount")
    return form.discount_type === "rate";
  if (key === "valid_until") return !isSignupCoupon(form);
  return true;
}

// 검증 실패한 첫 키를 반환(없으면 null). 문구는 AdminForm 의 기존 템플릿에
// 이 키를 끼워 넣어 만든다, 새 문구를 만들지 않는다.
// needsExpiry 는 새로 가입 쿠폰이 되는 저장이다(CPN-03#7.8).
export function validateForm(
  form: CouponForm,
  needsExpiry: boolean,
): keyof CouponForm | null {
  if (String(form.slug ?? "").trim() === "") return "slug";
  if (String(form.title ?? "").trim() === "") return "title";

  // 범위는 DB CHECK(coupons_discount_size_check, coupons_discount_amount_check)와 같다(CPN-02#5).
  if (form.discount_type !== "service") {
    const invalidKey = invalidDiscountKey(form);
    if (invalidKey) return invalidKey;
  }
  return invalidOperationKey(form, needsExpiry);
}

function invalidDiscountKey(form: CouponForm): keyof CouponForm | null {
  if (!DISCOUNT_TYPES.includes(form.discount_type)) return "discount_type";
  if (form.discount_type === "rate") {
    const rate = Number(form.discount_rate);
    if (!Number.isInteger(rate) || rate < 1 || rate > 99)
      return "discount_rate";
    if (String(form.max_discount_amount) !== "") {
      const max = Number(form.max_discount_amount);
      if (!Number.isInteger(max) || max < 1) return "max_discount_amount";
    }
  } else {
    const discount = Number(form.discount_amount);
    if (!Number.isInteger(discount) || discount <= 0) return "discount_amount";
  }

  const min = Number(form.min_amount);
  if (!Number.isInteger(min) || min < 0) return "min_amount";
  return null;
}

function invalidOperationKey(
  form: CouponForm,
  needsExpiry: boolean,
): keyof CouponForm | null {
  // coupons_grant_type_check 를 화면에서 먼저 건다, 23514 원문 노출 방지.
  if (!GRANT_TYPES.includes(form.grant_type)) return "grant_type";

  // 단체 쿠폰(tenant_id)은 조건형(auto)에만 얹는다(2026-08-27 org_code 기준
  // 결정, 2026-09-22 tenant_id 로 축 전환). 발급형은 이미 coupon_grants 로
  // "누가 쓸 수 있는가"를 정하고 있어 소속 축까지 겹치면 두 판정이 동시에
  // 걸려 운영이 헷갈린다, 소속 제한이 필요하면 발급을 끄고 소속만 쓴다.
  if (
    String(form.tenant_id ?? "").trim() !== "" &&
    form.grant_type === "granted"
  ) {
    return "tenant_id";
  }

  // `${key}_mode` 는 동적 조합 키라 CouponForm의 정적 키로 인덱싱할 수 없다 ,
  // rowToForm/formToPayload와 같은 이유로 Record 캐스트를 쓴다.
  const dynamicForm = form as unknown as Record<string, unknown>;
  for (const key of NULLABLE_KEYS.filter((key) => isFieldShown(form, key))) {
    const mode = dynamicForm[`${key}_mode`];
    if (mode !== "unlimited" && mode !== "value") return key;
    if (mode !== "value") continue;

    if (key === "valid_until") {
      if (String(form[key] ?? "").trim() === "") return key;
      continue;
    }

    const num = Number(form[key]);
    // coupons_max_uses_per_user_check 가 `is null or > 0` 이다, 여기서 막지 않으면 23514 원문이 노출된다.
    if (!Number.isInteger(num) || num <= 0) return key;
  }

  if (!isQuantity(form.max_redemptions)) return "max_redemptions";

  if (needsExpiry && expiryError(form)) return "expiry";

  // coupons_valid_period_check 를 화면에서 먼저 건다. 두 날짜 모두 YYYY-MM-DD 라 글자 비교가 날짜 비교다.
  if (
    form.valid_from !== "" &&
    !isSignupCoupon(form) &&
    form.valid_until_mode === "value" &&
    form.valid_until !== "" &&
    form.valid_from > form.valid_until
  ) {
    return "valid_from";
  }

  // sql/70 coupons_cap_derived_from_grant_type_check, 발급형은 1인당 사용
  // 횟수가 반드시 1, 조건형은 반드시 무제한이어야 한다. NullableField 가
  // max_uses_per_user 를 disabled 로 잠가 화면 조작으로는 어긋날 수 없지만,
  // rowToForm 이 들고 온 기존 값(전환 전 데이터)까지 방어해 저장 시 23514
  // 원문이 뜨지 않게 한다.
  if (form.grant_type === "granted") {
    if (
      form.max_uses_per_user_mode !== "value" ||
      Number(form.max_uses_per_user) !== 1
    ) {
      return "max_uses_per_user";
    }
  } else if (form.grant_type === "auto") {
    if (form.max_uses_per_user_mode !== "unlimited") {
      return "max_uses_per_user";
    }
  }

  return null;
}
