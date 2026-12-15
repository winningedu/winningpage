// 환불 신청 내역 메뉴 배지(REV-01#2). 접수, 검토중, 승인 건수를 보이고 0이면 숨긴다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get },
}));

import RefundMenuBadge from "@/pages/admin/revenue/RefundMenuBadge";

afterEach(() => http.get.mockReset());

function renderBadge(open: number) {
  http.get.mockImplementation(() => ({ json: async () => ({ open }) }));
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundMenuBadge />
    </QueryClientProvider>,
  );
}

test("처리할 건수를 배지로 보인다", async () => {
  renderBadge(3);
  expect(await screen.findByText("3")).toBeInTheDocument();
  expect(screen.getByText("처리할 환불 신청 3건")).toBeInTheDocument();
  expect(http.get).toHaveBeenCalledWith(
    "admin/refund-requests/badge",
    expect.anything(),
  );
});

test("0이면 배지를 숨긴다", async () => {
  const { container } = renderBadge(0);
  await waitFor(() => expect(http.get).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
