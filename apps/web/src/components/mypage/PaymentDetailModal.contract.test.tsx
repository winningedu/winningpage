// PaymentDetailModal 계약 내용 블록 노출 조건. 학생 신청 내역(asStudent)과 학부모 결제 내역이 같은 블록을 쓴다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/checkout/OrderContractDetails", () => ({
  default: ({ orderId }: { orderId: string }) => (
    <p>{`계약 내용 블록 ${orderId}`}</p>
  ),
}));

import PaymentDetailModal from "@/components/mypage/PaymentDetailModal";

function render(ui: ReactElement) {
  return rtlRender(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
}

const PAID = {
  id: "order_1",
  amount: 10000,
  paid_at: "2026-09-01T00:00:00.000Z",
};

describe("PaymentDetailModal 계약 내용", () => {
  it("학부모 결제 내역의 결제된 주문에 계약 내용 블록을 보인다", () => {
    render(
      <PaymentDetailModal open order={PAID} status="paid" onClose={() => {}} />,
    );

    expect(screen.getByText("계약 내용 블록 order_1")).toBeInTheDocument();
  });

  it("학생 신청 내역의 결제된 주문에도 같은 블록을 보인다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={PAID}
        status="paid"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("계약 내용 블록 order_1")).toBeInTheDocument();
  });

  it("아직 결제하지 않은 주문에는 보이지 않는다", () => {
    render(
      <PaymentDetailModal
        open
        order={{ ...PAID, paid_at: null }}
        status="enrollment_approved"
        onClose={() => {}}
      />,
    );

    expect(screen.queryByText(/계약 내용 블록/)).not.toBeInTheDocument();
  });
});
