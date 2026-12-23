// PaymentDetailModal 결제자 행과 학부모 상세의 결제 상태 문구.
// 결제자는 결제한 사람(orders.user_id)이다: 승인된 결제나 발급된 가상계좌가 있는 주문만 값을 보이고, 그 전에는 "-"다.
// 동의만 한 주문(approval_method='consent_only')은 학생이 결제자, 학부모 결제 주문(parent_pays)은 학부모가 결제자다.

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

const PAID = {
  id: "order_1",
  amount: 10000,
  created_at: "2026-09-01T00:00:00.000Z",
  paid_at: "2026-09-01T01:00:00.000Z",
  approval_method: "parent_pays",
};

function payerValue() {
  return screen.getByText("결제자").nextElementSibling;
}

describe("학생 상세의 결제자", () => {
  it("결제담당 행 이름을 결제자로 바꾼다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={PAID}
        status="paid"
        parentName="김부모"
        onClose={() => {}}
      />,
    );

    expect(screen.queryByText("결제담당")).not.toBeInTheDocument();
    expect(screen.getByText("결제자")).toBeInTheDocument();
  });

  it("학부모가 결제한 주문은 학부모 이름을 보인다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={PAID}
        status="paid"
        parentName="김부모"
        onClose={() => {}}
      />,
    );

    expect(payerValue()).toHaveTextContent("김부모 학부모님");
  });

  it("동의만 한 주문을 학생이 결제했으면 본인으로 보인다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={{ ...PAID, approval_method: "consent_only" }}
        status="paid"
        parentName="김부모"
        onClose={() => {}}
      />,
    );

    expect(payerValue()).toHaveTextContent("본인");
  });

  it("학생이 본인 이름으로 결제한 주문(self)은 본인으로 보인다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={{ ...PAID, approval_method: "self" }}
        status="paid"
        parentName="김부모"
        onClose={() => {}}
      />,
    );

    expect(payerValue()).toHaveTextContent("본인");
  });

  it("입금 대기 중인 가상계좌 주문도 발급된 계좌가 있으면 결제자를 보인다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={{
          ...PAID,
          paid_at: null,
          approval_method: "consent_only",
          virtual_account: { accountNumber: "110123456" },
        }}
        status="pending"
        onClose={() => {}}
      />,
    );

    expect(payerValue()).toHaveTextContent("본인");
  });

  it("승인된 결제도 발급된 가상계좌도 없으면 대시다", () => {
    render(
      <PaymentDetailModal
        open
        asStudent
        order={{ ...PAID, paid_at: null, approval_method: "consent_only" }}
        status="student_consent_pay"
        parentName="김부모"
        onClose={() => {}}
      />,
    );

    expect(payerValue()).toHaveTextContent("-");
  });
});

describe("학부모 상세의 결제 상태", () => {
  it("학생이 결제한 주문은 목록 배지와 같은 말을 쓴다", () => {
    render(
      <PaymentDetailModal
        open
        order={{ ...PAID, approval_method: "consent_only" }}
        status="parent_student_paid"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("결제 상태").nextElementSibling).toHaveTextContent(
      "학생 결제 완료",
    );
  });

  it("동의만 한 주문은 동의함(학생 결제 대기)로 보인다", () => {
    render(
      <PaymentDetailModal
        open
        order={{ ...PAID, paid_at: null, approval_method: "consent_only" }}
        status="parent_consented"
        onClose={() => {}}
      />,
    );

    expect(screen.getByText("결제 상태").nextElementSibling).toHaveTextContent(
      "동의함(학생 결제 대기)",
    );
  });
});
