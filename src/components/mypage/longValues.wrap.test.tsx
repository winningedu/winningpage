import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/mypage/bundleComposition", () => ({
  useBundleCompositionMap: () => new Map<string, string[]>(),
}));

import InfoRowList from "@/components/mypage/modal/InfoRowList";
import OrderAmountBreakdown from "@/components/mypage/OrderAmountBreakdown";
import ReceiptModal from "@/components/mypage/ReceiptModal";

const LONG = "가나다라마바사아자차카타파하".repeat(8);

describe("긴 값 줄바꿈", () => {
  it("InfoRowList 값은 잘리지 않고 줄바꿈된다", () => {
    render(<InfoRowList rows={[{ label: "상품명", value: LONG }]} />);

    const value = screen.getByText(LONG);
    expect(value).not.toHaveClass("truncate");
    expect(value).toHaveClass("break-keep", "wrap-anywhere", "min-w-0");
  });

  it("ReceiptModal 상품명 값은 잘리지 않고 줄바꿈된다", () => {
    render(
      <ReceiptModal
        open
        order={{ order_name: LONG, amount: 1000, method: "카드" }}
      />,
    );

    const value = screen.getByText(LONG);
    expect(value).not.toHaveClass("truncate");
    expect(value).toHaveClass("break-keep", "wrap-anywhere", "min-w-0");
  });

  it("OrderAmountBreakdown 결제 상품명은 잘리지 않고 줄바꿈된다", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <OrderAmountBreakdown
          order={{
            order_items: [{ name: LONG, list_price: 1000, price: 1000 }],
          }}
          amount={1000}
        />
      </QueryClientProvider>,
    );

    const name = screen.getByText(LONG);
    expect(name).not.toHaveClass("truncate");
    expect(name).toHaveClass("break-keep", "wrap-anywhere", "min-w-0");
  });
});
