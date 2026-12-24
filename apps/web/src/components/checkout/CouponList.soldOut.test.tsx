// 총 발행 수량이 소진된 쿠폰은 결제 화면에서 사유와 함께 고를 수 없게 보인다(CPN-01#9.7).

import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import CouponList from "@/components/checkout/CouponList";
import { mapCouponRow } from "@/components/checkout/couponRows";

test("CPN-01#9.7 sold_out 쿠폰은 발급 수량 소진 사유와 함께 고를 수 없다", () => {
  const onToggle = vi.fn();
  render(
    <CouponList
      coupons={[
        mapCouponRow({
          id: "c1",
          title: "소진된 쿠폰",
          discount_amount: 3000,
          valid_until: null,
          is_active: true,
          eligible: false,
          reason: "sold_out",
          owner_is_student: null,
        }),
      ]}
      selectedIds={new Set()}
      disabled={false}
      onToggle={onToggle}
      onClear={vi.fn()}
    />,
  );

  expect(screen.getByText("발급 수량이 모두 소진됐어요.")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: /소진된 쿠폰/ }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});
