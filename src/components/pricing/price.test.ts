import { describe, expect, it } from "vitest";
import {
  cartTotals,
  discountPercent,
  PRICE_LABELS,
} from "@/components/pricing/price";

describe("discountPercent", () => {
  it("할인이 없으면 null", () => {
    expect(discountPercent(10000, 10000)).toBeNull();
    expect(discountPercent(10000, 12000)).toBeNull();
    expect(discountPercent(0, 0)).toBeNull();
  });

  it("내림한 정수 % 를 돌려준다", () => {
    expect(discountPercent(40000, 36000)).toBe(10);
    expect(discountPercent(30000, 26850)).toBe(10);
    expect(discountPercent(29900, 20930)).toBe(30);
  });

  it("내려서 0% 가 되면 null", () => {
    expect(discountPercent(100000, 99500)).toBeNull();
  });
});

describe("cartTotals", () => {
  it("빈 장바구니는 모두 0", () => {
    expect(cartTotals([])).toEqual({
      listTotal: 0,
      saleTotal: 0,
      productDiscount: 0,
    });
  });

  it("정가가 없는 줄은 판매가를 정가로 본다", () => {
    expect(
      cartTotals([
        { listPrice: null, price: 5000, quantity: 1 },
        { listPrice: undefined, price: 3000, quantity: 1 },
      ]),
    ).toEqual({ listTotal: 8000, saleTotal: 8000, productDiscount: 0 });
  });

  it("수량을 곱하고 수량 0 줄은 0 이다", () => {
    expect(
      cartTotals([
        { listPrice: 10000, price: 9000, quantity: 3 },
        { listPrice: 10000, price: 9000, quantity: 0 },
      ]),
    ).toEqual({ listTotal: 30000, saleTotal: 27000, productDiscount: 3000 });
  });

  it("판매가가 정가보다 커도 할인은 0 미만이 아니다", () => {
    expect(
      cartTotals([{ listPrice: 1000, price: 2000, quantity: 1 }])
        .productDiscount,
    ).toBe(0);
  });
});

describe("PRICE_LABELS", () => {
  it("구매자 화면 금액 용어 한 벌", () => {
    expect(PRICE_LABELS).toEqual({
      listTotal: "정가 합계",
      productDiscount: "장기이용 할인",
      coupon: "쿠폰 할인",
      total: "총 결제 금액",
      bundleDiscount: "묶음할인",
      packageDiscount: "패키지 할인",
    });
  });
});
