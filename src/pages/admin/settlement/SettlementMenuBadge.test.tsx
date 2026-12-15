// "일일 정산" 메뉴 배지(REV-01#2). 미마감 일자 수를 보이고 0이면 숨긴다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get },
}));

import SettlementMenuBadge from "@/pages/admin/settlement/SettlementMenuBadge";

afterEach(() => http.get.mockReset());

function renderBadge(open: number) {
  http.get.mockImplementation(() => ({
    json: async (schema: { parse: (value: unknown) => unknown }) =>
      schema.parse({ open }),
  }));
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <SettlementMenuBadge />
    </QueryClientProvider>,
  );
}

test("미마감 일자 수를 배지로 보인다", async () => {
  renderBadge(4);
  const label = await screen.findByText("미마감 일일 정산 4일");
  expect(
    within(label.parentElement as HTMLElement).getByText("4"),
  ).toBeInTheDocument();
  expect(http.get).toHaveBeenCalledWith(
    "admin/settlements/badge",
    expect.anything(),
  );
});

test("0이면 배지를 숨긴다", async () => {
  const { container } = renderBadge(0);
  await waitFor(() => expect(http.get).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
