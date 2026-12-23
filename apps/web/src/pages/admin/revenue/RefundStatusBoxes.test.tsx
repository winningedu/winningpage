// 환불 신청 내역 맨 위의 대기, 완료 상태 박스(REV-02#3.4). 수만 보이고 누를 수 없다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get },
}));

import RefundStatusBoxes from "@/pages/admin/revenue/RefundStatusBoxes";

afterEach(() => http.get.mockReset());

function renderBoxes(json: () => Promise<unknown>) {
  http.get.mockImplementation(() => ({ json }));
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundStatusBoxes />
    </QueryClientProvider>,
  );
}

test("대기와 완료 건수를 보이고 누를 수 있는 것은 없다", async () => {
  renderBoxes(async () => ({ waiting: 1200, completed: 0 }));

  expect(await screen.findByText("대기 1,200건")).toBeInTheDocument();
  expect(screen.getByText("완료 0건")).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(http.get).toHaveBeenCalledWith(
    "admin/refund-requests/counts",
    expect.anything(),
  );
});

test("건수를 못 읽으면 0을 채우지 않고 오류를 보인다", async () => {
  renderBoxes(async () => {
    throw new Error("boom");
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "환불 건수를 불러오지 못했어요.",
  );
  expect(screen.queryByText(/건$/)).toBeNull();
});
