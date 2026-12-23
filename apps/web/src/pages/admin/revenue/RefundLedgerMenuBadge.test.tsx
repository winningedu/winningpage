// 환불 처리 대장 메뉴 배지(REV-01#2). 현금처리중인 대장 건수를 보이고 0이면 숨긴다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get },
}));

import RefundLedgerMenuBadge from "@/pages/admin/revenue/RefundLedgerMenuBadge";

afterEach(() => http.get.mockReset());

function renderBadge(open: number) {
  http.get.mockImplementation(() => ({ json: async () => ({ open }) }));
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundLedgerMenuBadge />
    </QueryClientProvider>,
  );
}

test("현금처리중 건수를 배지로 보인다", async () => {
  renderBadge(2);
  expect(await screen.findByText("2")).toBeInTheDocument();
  expect(screen.getByText("현금처리중 환불 2건")).toBeInTheDocument();
  expect(http.get).toHaveBeenCalledWith(
    "admin/refund-requests/cash-pending/badge",
    expect.anything(),
  );
});

test("0이면 배지를 숨긴다", async () => {
  const { container } = renderBadge(0);
  await waitFor(() => expect(http.get).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
