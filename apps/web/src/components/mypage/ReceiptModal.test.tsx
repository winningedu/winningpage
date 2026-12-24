// ReceiptModal. 입금 계좌는 입금 뒤 영수증에서만 보이고, 승인번호는 값이 있을 때만 보인다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import ReceiptModal from "@/components/mypage/ReceiptModal";

function render(ui: ReactElement) {
  return rtlRender(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
}

const VIRTUAL_ACCOUNT = {
  bank: "신한은행",
  accountNumber: "110260365412",
  customerName: "김학생",
};

describe("ReceiptModal 입금 계좌", () => {
  it("입금 전(paid_at 없음) 가상계좌 주문은 입금 계좌를 보이지 않는다", () => {
    render(
      <ReceiptModal
        open
        order={{
          amount: 1000,
          method: "가상계좌",
          paid_at: null,
          virtual_account: VIRTUAL_ACCOUNT,
        }}
      />,
    );

    expect(screen.queryByText("입금 계좌")).not.toBeInTheDocument();
  });

  it("입금 뒤에는 입금 계좌와 입금자명을 보인다", () => {
    render(
      <ReceiptModal
        open
        order={{
          amount: 1000,
          method: "가상계좌",
          paid_at: "2026-12-10T01:00:00.000Z",
          virtual_account: VIRTUAL_ACCOUNT,
        }}
      />,
    );

    expect(screen.getByText("입금 계좌")).toBeInTheDocument();
    expect(screen.getByText("입금자명")).toBeInTheDocument();
  });
});

describe("ReceiptModal 승인번호", () => {
  it("승인번호가 없으면 행을 숨긴다", () => {
    render(
      <ReceiptModal
        open
        order={{ amount: 1000, method: "카드", card: { cardType: "신용" } }}
      />,
    );

    expect(screen.queryByText("승인번호")).not.toBeInTheDocument();
  });

  it("승인번호가 있으면 결제수단과 상관없이 보인다", () => {
    render(
      <ReceiptModal
        open
        order={{
          amount: 1000,
          method: "간편결제",
          easy_pay: { provider: "카카오페이" },
          card: { approveNo: "30123456" },
        }}
      />,
    );

    expect(screen.getByText("30123456")).toBeInTheDocument();
  });
});
