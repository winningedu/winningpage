// PaymentDetailModal의 "현금영수증 보기" 버튼(QA 시트 행310) 노출 조건 회귀
// 테스트. order_items에 product_id를 주지 않아 useBundleCompositionMap의
// 서버 조회가 트리거되지 않는다(빈 productIds 이면 key="" 이고 enabled false,
// bundleComposition.ts 참고). 훅이 react-query 라 QueryClientProvider 로 감싼다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import PaymentDetailModal from "@/components/mypage/PaymentDetailModal";

function render(ui: ReactElement) {
  return rtlRender(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
}

const BASE_ORDER = {
  id: "order_1",
  amount: 10000,
  paid_at: "2026-09-01T00:00:00.000Z",
};

describe("PaymentDetailModal 현금영수증 보기 버튼", () => {
  it("cash_receipt.receiptUrl이 있으면 버튼을 보여준다", () => {
    render(
      <PaymentDetailModal
        open
        order={{
          ...BASE_ORDER,
          cash_receipt: { receiptUrl: "https://example.com/receipt/1" },
        }}
        status="paid"
        onClose={() => {}}
      />,
    );
    expect(
      screen.getByRole("button", { name: "현금영수증 보기" }),
    ).toBeInTheDocument();
  });

  it("receiptUrl이 없으면(미발급) 버튼을 렌더하지 않는다", () => {
    render(
      <PaymentDetailModal
        open
        order={{ ...BASE_ORDER, cash_receipt: null }}
        status="paid"
        onClose={() => {}}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "현금영수증 보기" }),
    ).not.toBeInTheDocument();
  });

  it("학생 화면(asStudent)에서는 receiptUrl이 있어도 버튼을 렌더하지 않는다", () => {
    render(
      <PaymentDetailModal
        open
        order={{
          ...BASE_ORDER,
          cash_receipt: { receiptUrl: "https://example.com/receipt/1" },
        }}
        status="paid"
        asStudent
        onClose={() => {}}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "현금영수증 보기" }),
    ).not.toBeInTheDocument();
  });
});
