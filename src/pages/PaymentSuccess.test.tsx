import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trackEvent } from "@/lib/analytics";
import PaymentSuccess from "@/pages/PaymentSuccess";

const mocks = vi.hoisted(() => ({
  confirmation: {} as Record<string, unknown>,
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/hooks/usePaymentConfirmation", () => ({
  usePaymentConfirmation: () => mocks.confirmation,
}));
vi.mock("@/hooks/useMemberType", () => ({
  useMemberType: () => ({ kind: "student" }),
}));
vi.mock("@/components/checkout/OrderContractDetails", () => ({
  default: ({ orderId }: { orderId: string }) => (
    <p>{`계약 내용 블록 ${orderId}`}</p>
  ),
}));
vi.mock("@/hooks/useSignupEnabled", () => ({
  useSignupEnabled: () => false,
}));

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/payment/success?orderId=o1&amount=1000"]}>
      <PaymentSuccess />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PaymentSuccess 카카오 문의 클릭 이벤트", () => {
  it("승인 확인이 지연된 화면의 문의 링크는 payment로 보낸다", () => {
    mocks.confirmation = { status: "error", errorMsg: "x", payment: null };
    renderPage();

    fireEvent.click(
      screen.getByRole("link", { name: "카카오톡으로 문의하기" }),
    );

    expect(trackEvent).toHaveBeenCalledWith("kakao_inquiry_click", {
      location: "payment",
    });
  });

  it("이용 등록 확인이 필요한 화면의 문의 링크는 payment로 보낸다", () => {
    mocks.confirmation = {
      status: "done",
      errorMsg: "",
      payment: {
        status: "DONE",
        totalAmount: 1000,
        access: { ok: false, error: "order_not_found" },
      },
    };
    renderPage();

    fireEvent.click(
      screen.getByRole("link", { name: "카카오톡으로 문의하기" }),
    );

    expect(trackEvent).toHaveBeenCalledWith("kakao_inquiry_click", {
      location: "payment",
    });
  });
});

describe("PaymentSuccess 계약 내용", () => {
  it("결제가 끝나면 주문의 계약 내용 블록을 보인다(결제자가 누구든 같다)", () => {
    mocks.confirmation = {
      status: "done",
      errorMsg: "",
      payment: { status: "DONE", totalAmount: 1000, access: { ok: true } },
    };
    renderPage();

    expect(screen.getByText("계약 내용 블록 o1")).toBeInTheDocument();
  });

  it("결제를 확인하지 못한 화면에는 보이지 않는다", () => {
    mocks.confirmation = { status: "error", errorMsg: "x", payment: null };
    renderPage();

    expect(screen.queryByText(/계약 내용 블록/)).not.toBeInTheDocument();
  });
});

function LoginProbe() {
  const { pathname, search } = useLocation();
  return <p>{`${pathname}${search}`}</p>;
}

describe("PaymentSuccess 로그인 필요", () => {
  it("승인에 로그인이 필요하면 같은 성공 주소(쿼리 포함)를 redirect 로 달아 로그인으로 보낸다", () => {
    mocks.confirmation = {
      status: "login_required",
      errorMsg: "",
      payment: null,
    };
    const success = "/payment/success?paymentKey=pk&orderId=o1&amount=1000";
    render(
      <MemoryRouter initialEntries={[success]}>
        <Routes>
          <Route path="/payment/success" element={<PaymentSuccess />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.getByText(`/login?redirect=${encodeURIComponent(success)}`),
    ).toBeInTheDocument();
  });
});

describe("PaymentSuccess 승인번호 행", () => {
  const card = { cardType: "신용", number: "12345678****", approveNo: "" };
  function paid(approveNo?: string) {
    mocks.confirmation = {
      status: "done",
      errorMsg: "",
      payment: {
        status: "DONE",
        orderId: "o1",
        totalAmount: 1000,
        card: { ...card, ...(approveNo !== undefined && { approveNo }) },
        access: { ok: true },
      },
    };
  }

  it("승인번호가 있으면 보인다", () => {
    paid("30123456");
    renderPage();

    expect(screen.getByText("카드사 승인 번호")).toBeInTheDocument();
    expect(screen.getByText("30123456")).toBeInTheDocument();
  });

  it("승인번호가 없으면 대시를 찍지 않고 행을 숨긴다", () => {
    paid("");
    renderPage();

    expect(screen.queryByText("카드사 승인 번호")).not.toBeInTheDocument();
  });
});
