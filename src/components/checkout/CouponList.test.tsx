import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CouponList from "@/components/checkout/CouponList";
import { mapCouponRow, mergeStackable } from "@/components/checkout/couponRows";

const rows = mergeStackable(
  [
    mapCouponRow({
      id: "c1",
      title: "신규 가입 쿠폰",
      discount_amount: 3000,
      valid_until: "2027-01-31",
      is_active: true,
      eligible: true,
      reason: null,
      owner_is_student: false,
    }),
    mapCouponRow({
      id: "c2",
      title: "최소 금액 쿠폰",
      discount_amount: 1000,
      min_amount: 100000,
      valid_until: null,
      is_active: true,
      eligible: false,
      reason: "below_min_amount",
      owner_is_student: null,
    }),
  ],
  { c1: true },
);

describe("CouponList", () => {
  it("보유 쿠폰 수, 소유자, 사용할 수 없는 이유를 보여준다", () => {
    render(
      <CouponList
        coupons={rows}
        selectedIds={new Set()}
        disabled={false}
        onToggle={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByText("보유 쿠폰 2장")).toBeTruthy();
    expect(screen.getByText("학부모 쿠폰")).toBeTruthy();
    expect(screen.getByText("2027.01.31까지")).toBeTruthy();
    expect(screen.getByText("최소 결제 금액에 미치지 않습니다.")).toBeTruthy();
  });

  it("쿠폰을 누르면 id 로 알리고, 사용할 수 없는 쿠폰은 누를 수 없다", () => {
    const onToggle = vi.fn();
    render(
      <CouponList
        coupons={rows}
        selectedIds={new Set()}
        disabled={false}
        onToggle={onToggle}
        onClear={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /신규 가입 쿠폰/ }));
    expect(onToggle).toHaveBeenCalledWith("c1");
    expect(
      (
        screen.getByRole("button", {
          name: /최소 금액 쿠폰/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("쿠폰 사용 안함을 누르면 선택을 비운다", () => {
    const onClear = vi.fn();
    render(
      <CouponList
        coupons={rows}
        selectedIds={new Set(["c1"])}
        disabled={false}
        onToggle={vi.fn()}
        onClear={onClear}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "쿠폰 사용 안함" }));
    expect(onClear).toHaveBeenCalled();
  });
});
