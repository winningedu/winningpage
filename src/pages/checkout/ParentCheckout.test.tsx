import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trackEvent } from "@/lib/analytics";
import ParentCheckout from "@/pages/checkout/ParentCheckout";

const mocks = vi.hoisted(() => ({
  requestPayment: vi.fn(),
  matchedHook: vi.fn(),
  orderName: "테스트 주문",
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("@/config/site", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/config/site")>();
  return { ...original, site: { ...original.site, brandName: "스쿨멘토" } };
});

// 재개 모드(수락 완료, 결제만 남음)로 고정해 쿠폰과 카탈로그 조회를 건너뛴다.
vi.mock("@/pages/checkout/useEnrollmentOrder", () => {
  const value = {
    order: {
      id: "o1",
      status: "pending",
      approval_status: "approved",
      get order_name() {
        return mocks.orderName;
      },
      list_amount: 10000,
      discount_amount: 0,
      amount: 10000,
      student_profile_id: null,
    },
    orderItems: [
      {
        id: 1,
        name: "상품",
        list_price: 10000,
        price: 10000,
        quantity: 1,
        product_id: "p1",
        service_key: "goal",
      },
    ],
    orderError: null,
    orderLoading: false,
    isResume: true,
    approvedOrder: { order_id: "o1", amount: 10000 },
    setApprovedOrder: vi.fn(),
  };
  return { useEnrollmentOrder: () => value };
});

vi.mock("@/pages/checkout/usePaymentAgreementHistory", () => ({
  usePaymentAgreementHistory: () => [true, vi.fn()],
}));

vi.mock("@/hooks/useTermsDocs", () => ({
  useTermsDocs: () => ({ docs: null, loading: false, error: null }),
}));

vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({ isPending: false, data: { name: "김학부모" } }),
}));

vi.mock("@/lib/products", () => ({
  filterOrgProducts: (services: unknown[]) => services,
  useMatchedTenantIds: (...args: unknown[]) => {
    mocks.matchedHook(...args);
    return { ids: [], loaded: true };
  },
  useProducts: () => ({ services: [], loading: false, error: null }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/lib/toss", () => ({
  ANONYMOUS: "ANONYMOUS",
  getTossPayments: async () => ({
    payment: () => ({ requestPayment: mocks.requestPayment }),
  }),
}));

function renderCheckout(entry = "/checkout/parent?order=o1") {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <QueryClientProvider client={new QueryClient()}>
        <ParentCheckout />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.orderName = "테스트 주문";
  mocks.requestPayment.mockResolvedValue(undefined);
});

describe("ParentCheckout 결제 시작 이벤트", () => {
  it("가상계좌로 결제창을 열기 전에 checkout_start를 virtual_account로 보낸다", async () => {
    renderCheckout();

    fireEvent.click(screen.getByRole("button", { name: "가상계좌" }));
    fireEvent.click(screen.getByRole("button", { name: /결제하기$/ }));

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(trackEvent).toHaveBeenCalledWith("checkout_start", {
      method: "virtual_account",
    });
    expect(vi.mocked(trackEvent).mock.invocationCallOrder[0]).toBeLessThan(
      mocks.requestPayment.mock.invocationCallOrder[0] as number,
    );
  });

  it("카드로 결제창을 열기 전에 checkout_start를 card로 보낸다", async () => {
    renderCheckout();

    fireEvent.click(screen.getByRole("button", { name: "신용/체크카드" }));
    fireEvent.click(screen.getByRole("button", { name: /결제하기$/ }));

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(trackEvent).toHaveBeenCalledWith("checkout_start", {
      method: "card",
    });
    expect(vi.mocked(trackEvent).mock.invocationCallOrder[0]).toBeLessThan(
      mocks.requestPayment.mock.invocationCallOrder[0] as number,
    );
  });
});

describe("ParentCheckout 소속 한정 상품", () => {
  it("PRD-04#6.4 소속 목록은 주문의 학생 기준으로 좁혀 읽는다", () => {
    renderCheckout();

    expect(mocks.matchedHook).toHaveBeenCalled();
    for (const [, options] of mocks.matchedHook.mock.calls) {
      expect(options).toEqual({ narrow: true });
    }
  });
});

describe("ParentCheckout 결제창 주문명", () => {
  it("주문명이 비어 있으면 현재 사이트 이름으로 채운다", async () => {
    mocks.orderName = "";
    renderCheckout();

    fireEvent.click(screen.getByRole("button", { name: "신용/체크카드" }));
    fireEvent.click(screen.getByRole("button", { name: /결제하기$/ }));

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.requestPayment).toHaveBeenCalledWith(
      expect.objectContaining({ orderName: "스쿨멘토 서비스" }),
    );
  });
});

// decisions (2)-6(2026-12-10): 동의 화면은 없다. 옛 주소(consent=1)는 결제 화면으로 연다.
describe("ParentCheckout 옛 consent 주소", () => {
  it("consent=1 이어도 결제 화면을 연다", () => {
    renderCheckout("/checkout?order=o1&consent=1");

    expect(
      screen.getByRole("button", { name: /결제하기$/ }),
    ).toBeInTheDocument();
  });
});
