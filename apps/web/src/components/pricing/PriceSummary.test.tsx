import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PriceSummary from "@/components/pricing/PriceSummary";

const rows = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("dl > div"), (row) => [
    row.querySelector("dt")?.textContent,
    row.querySelector("dd")?.textContent,
  ]);

describe("PriceSummary", () => {
  it("정가 합계, 할인, 쿠폰, 총액 순서로 보이고 할인에는 빼기 기호를 붙인다", () => {
    const { container } = render(
      <PriceSummary
        listTotal={40000}
        productDiscount={4000}
        couponDiscount={1000}
        total={35000}
      />,
    );
    expect(rows(container)).toEqual([
      ["정가 합계", "40,000원"],
      ["장기이용 할인", "-4,000원"],
      ["쿠폰 할인", "-1,000원"],
      ["총 결제 금액", "35,000원"],
    ]);
  });

  it("패키지 상품의 할인은 패키지 할인 줄로 나눠 보인다", () => {
    const { container } = render(
      <PriceSummary
        listTotal={40000}
        productDiscount={6000}
        packageDiscount={2000}
        total={34000}
      />,
    );
    expect(rows(container)).toEqual([
      ["정가 합계", "40,000원"],
      ["패키지 할인", "-2,000원"],
      ["장기이용 할인", "-4,000원"],
      ["총 결제 금액", "34,000원"],
    ]);
  });

  it("할인과 쿠폰이 없으면 총 결제 금액 한 줄만 보인다", () => {
    const { container } = render(
      <PriceSummary listTotal={10000} productDiscount={0} total={10000} />,
    );
    expect(rows(container)).toEqual([["총 결제 금액", "10,000원"]]);
  });

  it("쿠폰만 있으면 정가 합계, 쿠폰 할인, 총 결제 금액을 보인다", () => {
    const { container } = render(
      <PriceSummary
        listTotal={10000}
        productDiscount={0}
        couponDiscount={1000}
        total={9000}
      />,
    );
    expect(rows(container).map(([label]) => label)).toEqual([
      "정가 합계",
      "쿠폰 할인",
      "총 결제 금액",
    ]);
  });
});
