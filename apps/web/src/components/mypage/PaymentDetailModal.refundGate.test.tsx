// PaymentDetailModal [환불 신청] 노출. 서버가 준 최대 환불 금액이 0이거나 상태가 끝났으면 버튼을 보이지 않는다.
// 입금 기한이 지난 가상계좌 주문은 환불 신청과 영수증을 모두 보이지 않는다.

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

const ORDER = {
  id: "order_1",
  amount: 12000,
  created_at: "2026-12-09T00:00:00.000Z",
  paid_at: "2026-12-09T01:00:00.000Z",
  approval_method: "parent_pays",
  max_refund_amount: 12000,
};

function open(status: string, extra: object = {}) {
  render(
    <PaymentDetailModal
      open
      order={{ ...ORDER, ...extra }}
      status={status}
      onClose={() => {}}
    />,
  );
}

const refundButton = () => screen.queryByRole("button", { name: "환불 신청" });
const receiptButton = () =>
  screen.queryByRole("button", { name: "영수증 보기" });

describe("환불 신청 버튼", () => {
  it("결제 완료이고 최대 환불 금액이 있으면 보인다", () => {
    open("paid");
    expect(refundButton()).toBeInTheDocument();
  });

  it("일부 환불이고 최대 환불 금액이 남아 있으면 보인다", () => {
    open("refund_partial");
    expect(refundButton()).toBeInTheDocument();
  });

  it("최대 환불 금액이 0이면 결제 완료여도 보이지 않는다", () => {
    open("paid", { max_refund_amount: 0 });
    expect(refundButton()).not.toBeInTheDocument();
  });

  it.each(["refund_completed", "deposit_expired", "payment_canceled"])(
    "상태 %s 에서는 보이지 않는다",
    (status) => {
      open(status);
      expect(refundButton()).not.toBeInTheDocument();
    },
  );
});

describe("입금 기한 만료 주문", () => {
  it("영수증 보기를 보이지 않는다", () => {
    open("deposit_expired", {
      paid_at: null,
      virtual_account: {
        bank: "신한은행",
        accountNumber: "110260365412",
        dueDate: "2026-12-08T09:00:00.000Z",
      },
    });
    expect(receiptButton()).not.toBeInTheDocument();
    expect(screen.queryByText("입금 안내")).not.toBeInTheDocument();
  });

  it("상태 말을 입금 기한 만료로 보인다", () => {
    open("deposit_expired", { paid_at: null });
    expect(screen.getAllByText("입금 기한 만료").length).toBeGreaterThan(0);
  });
});
