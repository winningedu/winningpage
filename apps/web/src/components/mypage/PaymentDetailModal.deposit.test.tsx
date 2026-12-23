// PaymentDetailModal 입금 안내. 입금 대기 중인 가상계좌 주문의 상세에 입금 계좌, 입금자명, 입금기한을 보인다.
// 시각은 보는 사람 브라우저 시간대다. 입금 전에는 영수증을 보이지 않는다(학부모 화면).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PaymentDetailModal from "@/components/mypage/PaymentDetailModal";

function render(ui: ReactElement) {
  return rtlRender(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
}

const WAITING = {
  id: "order_1",
  amount: 12000,
  created_at: "2026-12-09T00:00:00.000Z",
  paid_at: null,
  approval_method: "consent_only",
  virtual_account: {
    bank: "신한은행",
    accountNumber: "110260365412",
    customerName: "김학생",
    dueDate: "2026-12-10T09:00:00.000Z",
  },
};

const originalTz = process.env.TZ;

beforeEach(() => {
  process.env.TZ = "Asia/Seoul";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T06:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe("입금 안내 블록", () => {
  it("입금 대기 주문에 계좌, 입금자명, 입금기한과 남은 시간을 보인다", () => {
    render(
      <PaymentDetailModal
        open
        order={WAITING}
        status="pending"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("입금 안내")).toBeInTheDocument();
    expect(screen.getByText("신한은행 110260365412")).toBeInTheDocument();
    expect(screen.getByText("김학생")).toBeInTheDocument();
    // 2026-12-10T09:00Z 는 브라우저 시간대(Asia/Seoul)로 18:00 이고 지금(15:00)부터 3시간 남았다.
    expect(
      screen.getByText("2026.12.10 18:00 (3시간 후 마감)"),
    ).toBeInTheDocument();
  });

  it("계좌번호 복사 버튼은 계좌번호만 클립보드에 넣는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    vi.stubGlobal("isSecureContext", true);
    render(
      <PaymentDetailModal
        open
        order={WAITING}
        status="pending"
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "계좌번호 복사하기" }));

    expect(writeText).toHaveBeenCalledWith("110260365412");
    expect(await screen.findByText("복사되었습니다")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("결제가 끝난 주문에는 보이지 않는다", () => {
    render(
      <PaymentDetailModal
        open
        order={{ ...WAITING, paid_at: "2026-12-10T05:00:00.000Z" }}
        status="paid"
        onClose={() => {}}
      />,
    );

    expect(screen.queryByText("입금 안내")).not.toBeInTheDocument();
  });

  it("학생 상세에는 입금 금액도 보인다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={WAITING}
        status="pending"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("입금 금액")).toBeInTheDocument();
    expect(screen.getByText("12,000원")).toBeInTheDocument();
  });
});

describe("입금 전 영수증", () => {
  it("학부모 상세는 입금 전에 영수증 보기와 현금영수증 보기를 보이지 않는다", () => {
    render(
      <PaymentDetailModal
        open
        order={{
          ...WAITING,
          cash_receipt: { receiptUrl: "https://example.com/receipt/1" },
        }}
        status="pending"
        onClose={() => {}}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "영수증 보기" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "현금영수증 보기" }),
    ).not.toBeInTheDocument();
  });
});
