import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));

import OrderPaymentTerms from "@/pages/checkout/OrderPaymentTerms";

const CONTRACT = {
  orderId: "o1",
  productNames: [],
  paidAmount: null,
  paidAt: null,
  usagePeriod: null,
  payerName: null,
  terms: {
    version: "v1",
    title: "결제 서비스 이용약관",
    content: "제1조 (목적)\n동의한 판 본문",
  },
};

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/payment-terms/order/:orderId"
            element={<OrderPaymentTerms />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
});

describe("OrderPaymentTerms", () => {
  it("이 주문의 결제자가 동의한 판의 제목, 버전, 본문을 보인다", async () => {
    mocks.get.mockResolvedValue(CONTRACT);

    renderAt("/payment-terms/order/o1");

    expect(await screen.findByText("동의한 판 본문")).toBeVisible();
    expect(screen.getByText("결제 서비스 이용약관 v1")).toBeVisible();
    expect(mocks.get).toHaveBeenCalledWith(
      "checkout/order-contract",
      expect.objectContaining({ searchParams: { orderId: "o1" } }),
    );
  });

  it("동의한 판의 본문이 없으면 다른 판으로 대신하지 않고 본문을 그리지 않는다", async () => {
    mocks.get.mockResolvedValue({
      ...CONTRACT,
      terms: { ...CONTRACT.terms, content: null },
    });

    renderAt("/payment-terms/order/o1");

    expect(
      await screen.findByText("동의한 약관 본문을 찾을 수 없습니다."),
    ).toBeVisible();
    expect(screen.queryByText("제1조 (목적)")).not.toBeInTheDocument();
  });
});
