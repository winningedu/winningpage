// PaymentDetailModal 안내 결과. 자동 취소 안내와 환불 계좌 입력 요청을 결제한 사람에게 못 보냈으면 상세에 그 상태를 보인다(REV-02#1.16).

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
};

describe("안내 결과", () => {
  it("전화번호가 없어 못 보냈으면 그 이유를 보인다", () => {
    render(
      <PaymentDetailModal
        open
        order={{ ...ORDER, payer_notice_state: "no_phone" }}
        status="paid"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("알림톡 안내")).toBeInTheDocument();
    expect(
      screen.getByText("등록된 휴대폰 번호가 없어 알림톡을 보내지 못했어요."),
    ).toBeInTheDocument();
  });

  it("발송이 실패했으면 그 사실을 보인다", () => {
    render(
      <PaymentDetailModal
        open
        order={{ ...ORDER, payer_notice_state: "failed" }}
        status="paid"
        onClose={() => {}}
      />,
    );

    expect(
      screen.getByText(
        "알림톡을 보내지 못했어요. 이 화면에서 내용을 확인해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it.each(["sent", null] as const)(
    "보냈거나 안 보냈으면(%s) 아무것도 보이지 않는다",
    (state) => {
      render(
        <PaymentDetailModal
          open
          order={{ ...ORDER, payer_notice_state: state }}
          status="paid"
          onClose={() => {}}
        />,
      );

      expect(screen.queryByText("알림톡 안내")).not.toBeInTheDocument();
    },
  );
});
