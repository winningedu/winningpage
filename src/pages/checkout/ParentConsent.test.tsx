// 학부모 동의 화면. 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가):
// "동의 화면은 결제 직전 확인과 같은 내용(상품, 금액, ... 환불 규칙)을 보이고 [동의]를 받는다. 동의 단계에서는 상품을 바꾸지 못한다. ... 동의만 할 때는 쿠폰을 붙이지 않는다."
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

vi.mock("./useEnrollmentOrder", () => {
  const value = {
    order: {
      id: "o1",
      status: "pending",
      approval_status: "requested",
      approval_method: "parent_pays",
      order_name: "테스트 주문",
      list_amount: 12000,
      discount_amount: 2000,
      amount: 10000,
      student_profile_id: "s1",
    },
    orderItems: [
      {
        id: 1,
        name: "목표관리 1개월",
        list_price: 12000,
        price: 10000,
        quantity: 1,
        product_id: "p1",
        service_key: "goal",
      },
    ],
    orderError: null,
    orderLoading: false,
  };
  return { useEnrollmentOrder: () => value };
});

vi.mock("@/hooks/useTermsDocs", () => ({
  useTermsDocs: () => ({
    docs: {
      refund_notice: {
        title: "환불 안내",
        content: "7일 안에 환불할 수 있습니다.",
      },
      payment_terms: { title: "결제 약관", content: "약관" },
      payment_consent: { title: "결제 동의", content: "동의" },
    },
    loading: false,
    error: null,
  }),
}));

import { ApiError } from "@/lib/http/client";
import ParentConsent from "./ParentConsent";

const CONSENTED = {
  items: [
    {
      order_id: "o1",
      status: "pending",
      approval_status: "approved",
      approval_method: "consent_only",
      amount: 10000,
      consented_at: "2026-12-07T01:00:00Z",
    },
  ],
};

function LocationProbe() {
  const location = useLocation();
  return (
    <p data-testid="location">{`${location.pathname}${location.search}`}</p>
  );
}

function renderConsent() {
  render(
    <MemoryRouter initialEntries={["/checkout?order=o1&consent=1"]}>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <ParentConsent orderId="o1" />
        <LocationProbe />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.post.mockReset();
});

describe("ParentConsent 이용 기간", () => {
  it("동의할 때는 이용 권한이 아직 없어 이용 기간 값의 출처가 비어 있으므로 이용 기간을 그리지 않는다", () => {
    renderConsent();

    expect(screen.queryByText(/이용 기간/)).not.toBeInTheDocument();
  });
});

describe("ParentConsent", () => {
  it("상품, 금액, 환불 규칙을 보이고 쿠폰 선택은 없다", () => {
    renderConsent();

    expect(screen.getByText("목표관리 1개월")).toBeInTheDocument();
    expect(screen.getAllByText("10,000원").length).toBeGreaterThan(0);
    expect(
      screen.getByText("7일 안에 환불할 수 있습니다."),
    ).toBeInTheDocument();
    expect(screen.queryByText("쿠폰 선택")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "동의" })).toBeEnabled();
  });

  it("동의를 누르면 주문 id 만 보내고 결제 내역으로 돌아간다", async () => {
    mocks.post.mockResolvedValue(CONSENTED);
    renderConsent();

    fireEvent.click(screen.getByRole("button", { name: "동의" }));

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("checkout/consent-enrollment", {
        json: { orderId: "o1" },
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/mypage?tab=payments",
      ),
    );
  });

  it("이미 처리된 요청이면 안내 문구를 보이고 화면에 머문다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code: "ORDER_NOT_PENDING", detail: "x" }),
    );
    renderConsent();

    fireEvent.click(screen.getByRole("button", { name: "동의" }));

    expect(
      await screen.findByText("이미 처리된 결제 요청입니다."),
    ).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/checkout");
  });

  it("자녀가 만 14세 미만이거나 생년월일이 없으면 동의만 할 수 없다는 안내 문구를 보인다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 403,
        code: "STUDENT_AGE_NOT_ELIGIBLE",
        detail: "x",
      }),
    );
    renderConsent();

    fireEvent.click(screen.getByRole("button", { name: "동의" }));

    expect(
      await screen.findByText(
        "자녀가 만 14세 미만이거나 생년월일을 입력하지 않았으면 동의만 할 수 없어요. 직접 결제해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("학부모 연결이 해제됐으면 안내 문구를 보인다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code: "PARENT_LINK_REMOVED", detail: "x" }),
    );
    renderConsent();

    fireEvent.click(screen.getByRole("button", { name: "동의" }));

    expect(
      await screen.findByText("학부모 연결이 해제되어 동의할 수 없어요."),
    ).toBeInTheDocument();
  });
});
