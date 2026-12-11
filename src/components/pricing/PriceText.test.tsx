import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ListPrice, SalePrice } from "@/components/pricing/PriceText";

describe("PriceText", () => {
  it("ListPrice 는 숨은 정가 라벨을 가진 취소선이다", () => {
    const { container } = render(<ListPrice amount={40000} />);
    const strike = container.querySelector("s");
    expect(strike).toHaveTextContent("정가 40,000원");
    expect(strike?.querySelector(".sr-only")).toHaveTextContent("정가");
  });

  it("SalePrice 는 숨은 판매가 라벨을 앞에 둔다", () => {
    const { container } = render(<SalePrice amount={36000} />);
    expect(container).toHaveTextContent("판매가 36,000원");
    expect(container.querySelector(".sr-only")).toHaveTextContent("판매가");
  });
});
