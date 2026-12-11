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

// Checkout.jsx(src/pages/Checkout.jsx) 의 쿠폰 사유 문구,코드 미발견 문구를 그대로
// 재사용한다, 같은 fn_usable_coupons/fn_coupon_by_code 반환 형태를 쓰는 화면이라
// 사유 코드 7종,안내 문구가 동일하다(코퍼스 재사용, 신규 문구 아님).
export const COUPON_REASON_TEXT: Record<string, string> = {
  below_min_amount: "최소 결제 금액에 미치지 않습니다.",
  expired: "사용 기한이 지났습니다.",
  already_used: "이미 사용한 쿠폰입니다.",
  inactive: "사용할 수 없는 쿠폰입니다.",
  login_required: "로그인 후 사용할 수 있습니다.",
  sold_out: "발급 수량이 모두 소진되었습니다.",
  not_granted: "발급받지 않은 쿠폰입니다.",
  // 단체 쿠폰(coupons.tenant_id, 20260827010205, 2026-09-22 tenant 전환) ,
  // 학생,학부모 둘 다 소속이 일치하지 않을 때.
  org_mismatch: "소속 코드가 일치하는 회원만 사용할 수 있는 단체 쿠폰입니다.",
  // org 한정 상품(products.tenant_id, 2026-09-01) 포함 주문, fn_usable_coupons/
  // fn_coupon_by_code 에 p_order_id 를 넘기면 이 사유로 전부 배제된다. 아래
  // hasOrgProductInOrder 가 이미 쿠폰 섹션 자체를 안내문으로 대체해 이 문구가
  // 화면에 실제로 노출될 일은 없지만(방어적 매핑), 다른 경로에서 이 reason이
  // 새어 나와도 원문 코드가 아니라 한국어 문구로 보이게 해 둔다.
  org_product_excluded: "쿠폰 적용 대상이 아닙니다.",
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
    // fn_usable_coupons / fn_coupon_by_code 는 stackable 을 돌려주지 않는다 ,
    // coupons 테이블에서 따로 읽어 아래 mergeStackable 로 채운다. 값을 모르는
    // 동안은 false(비중복)로 둔다. 보수적인 쪽이 맞다, 중복 가능하다고
    // 잘못 보이면 화면 할인액이 서버보다 커져 사용자가 틀린 금액을 본다.
    stackable: false,
  };
}

// 서버(fn_respond_enrollment, sql/71)의 쿠폰 적용 규칙
//  , stackable = false 끼리는 최고액 **1장만** 적용(v_best_nonstack_idx)
//  , stackable = true 는 전부 합산
// 화면이 이 규칙을 모르면 여러 장 체크한 합계를 보여주고, 서버는 1장만
// 적용해 결제 직전에 금액이 바뀐다(skipped_coupon_ids to amountMismatch 는
// 이미 결제 버튼을 누른 뒤의 사후 경고다). 그래서 선택 단계에서부터 같은
// 규칙을 적용한다.
//
// stackable 은 coupons 테이블에서 직접 읽는다, `coupons public read`
// (is_active = true, sql/10)로 열려 있어 마이그레이션이 필요 없다.
export function mergeStackable(
  rows: CouponRow[],
  stackableById: Record<string, boolean>,
): CouponRow[] {
  return rows.map((row) => ({
    ...row,
    stackable: stackableById[row.id] === true,
  }));
}

// 비중복 쿠폰을 새로 고르면 기존에 골라둔 비중복 쿠폰을 해제한다(서버가 최고액 1장만 적용한다). 중복 가능 쿠폰은 건드리지 않는다.
export function toggleCouponSelection(
  prev: ReadonlySet<string>,
  id: string,
  stackableById: Record<string, boolean>,
) {
  const next = new Set(prev);
  if (next.has(id)) {
    next.delete(id);
    return next;
  }
  if (stackableById[id] !== true) {
    for (const selectedId of prev) {
      if (stackableById[selectedId] !== true) next.delete(selectedId);
    }
  }
  next.add(id);
  return next;
}
