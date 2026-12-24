import { MIN_SALE_PRICE } from "@winning/core/product/price.js";
import type { CouponRow } from "@/components/checkout/types";

interface CouponRowInput {
  id: string;
  title: string;
  discount_amount: number;
  min_amount?: number | null;
  valid_until: string | null;
  is_active: boolean;
  eligible: boolean;
  reason: string | null;
  owner_is_student: boolean | null;
}

// Checkout.jsx(apps/web/src/pages/Checkout.jsx) 의 쿠폰 사유 문구,코드 미발견 문구를 그대로
// 재사용한다, 같은 fn_usable_coupons/fn_coupon_by_code 반환 형태를 쓰는 화면이라
// 사유 코드 7종,안내 문구가 동일하다(코퍼스 재사용, 신규 문구 아님).
export const COUPON_REASON_TEXT: Record<string, string> = {
  below_min_amount: "최소 결제 금액에 미치지 않아요.",
  // 적용 범위와 적용 제외 상품(CPN-02#7, #8).
  not_applicable: "이 상품에는 쓸 수 없는 쿠폰이에요.",
  exceeds_applicable: "적용되는 상품의 금액이 할인 금액보다 커야 쓸 수 있어요.",
  // 쿠폰을 쓴 뒤 결제 금액이 하한(MIN_SALE_PRICE)보다 적어지는 경우(CPN-02#5.7).
  below_min_paid_amount: `쿠폰을 쓰면 결제 금액이 ${MIN_SALE_PRICE}원보다 적어져서 쓸 수 없어요.`,
  expired: "사용 기한이 지났어요.",
  already_used: "이미 사용한 쿠폰이에요.",
  inactive: "사용할 수 없는 쿠폰이에요.",
  login_required: "로그인 후 사용할 수 있어요.",
  sold_out: "발급 수량이 모두 소진됐어요.",
  not_granted: "발급받지 않은 쿠폰이에요.",
  // 단체 쿠폰(coupons.tenant_id, 20260827010205, 2026-09-22 tenant 전환) ,
  // 학생,학부모 둘 다 소속이 일치하지 않을 때.
  org_mismatch: "소속 코드가 일치하는 회원만 사용할 수 있는 단체 쿠폰이에요.",
  // org 한정 상품(products.tenant_id, 2026-09-01) 포함 주문, fn_usable_coupons/
  // fn_coupon_by_code 에 p_order_id 를 넘기면 이 사유로 전부 배제된다. 아래
  // hasOrgProductInOrder 가 이미 쿠폰 섹션 자체를 안내문으로 대체해 이 문구가
  // 화면에 실제로 노출될 일은 없지만(방어적 매핑), 다른 경로에서 이 reason이
  // 새어 나와도 원문 코드가 아니라 한국어 문구로 보이게 해 둔다.
  org_product_excluded: "쿠폰 적용 대상이 아니에요.",
  // 서비스 제공 쿠폰의 코드(CPN-02#4). 결제에서는 쓰지 않는다.
  service_code: "마이페이지 쿠폰에서 받을 수 있는 코드예요",
};
// fn_usable_coupons/fn_coupon_by_code 공통 반환 형태(owner_profile_id/owner_is_student
// 포함, dev pg_proc 실측). code 는 P1-1 하드닝 이후 반환되지 않는다(Checkout.jsx:149 주석과 동일).
export function mapCouponRow(c: CouponRowInput): CouponRow {
  return {
    id: c.id,
    title: c.title,
    discount: c.discount_amount,
    minAmount: c.min_amount || 0,
    validUntil: c.valid_until,
    isActive: c.is_active,
    eligible: c.eligible,
    reason: c.reason,
    ownerIsStudent: c.owner_is_student,
  };
}

// 쿠폰은 다른 쿠폰과 함께 쓰지 못한다(CPN-02#6). 새로 고르면 앞의 선택은 풀리고, 고른 쿠폰을 다시 누르면 풀린다.
export function toggleCouponSelection(prev: ReadonlySet<string>, id: string) {
  return new Set(prev.has(id) ? [] : [id]);
}
