import { describe, expect, it } from "vitest";
import {
  COUPON_REASON_TEXT,
  toggleCouponSelection,
} from "@/components/checkout/couponRows";

describe("toggleCouponSelection", () => {
  it("새 쿠폰을 고르면 앞에 고른 쿠폰은 풀린다", () => {
    expect([...toggleCouponSelection(new Set(["c1"]), "c2")]).toEqual(["c2"]);
  });

  it("고른 쿠폰을 다시 누르면 선택이 풀린다", () => {
    expect(toggleCouponSelection(new Set(["c1"]), "c1").size).toBe(0);
  });

  it("아무것도 고르지 않았으면 눌린 쿠폰 한 장만 고른다", () => {
    expect([...toggleCouponSelection(new Set(), "c1")]).toEqual(["c1"]);
  });
});

describe("COUPON_REASON_TEXT", () => {
  it("CPN-02#5.7 쓴 뒤 결제 금액이 200원보다 적어지는 쿠폰은 사유 문구가 있다", () => {
    expect(COUPON_REASON_TEXT.below_min_paid_amount).toBe(
      "쿠폰을 쓰면 결제 금액이 200원보다 적어져서 쓸 수 없어요.",
    );
  });
});
