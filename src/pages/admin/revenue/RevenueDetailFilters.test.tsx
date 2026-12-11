// 상세 목록의 검색, 결제일 기간, 필터 초기화(REV-01#15)와 내려받기(REV-01#18.3).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());

vi.mock("#core/time/zone.js", () => ({
  browserTimeZone: () => "Asia/Seoul",
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

const item = (id: number, overrides: Record<string, unknown>) => ({
  order_item_id: id,
  order_id: `order-${id}`,
  paid_at: "2026-11-02T03:00:00Z",
  payer_name: `결제자${id}`,
  payer_email: null,
  student_name: `학생${id}`,
  service_key: "goal",
  item_name: `상품${id}`,
  approve_no: `AP-${id}`,
  list_amount: 1000,
  discount_amount: 0,
  paid_amount: 1000,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: 1000,
  status_word: "결제완료",
  ...overrides,
});

const rows = [
  item(1, { student_name: "김하늘" }),
  item(2, { order_id: "ORD-20261102-XYZ" }),
  item(3, { approve_no: "77881234" }),
  item(4, { item_name: "수행평가 패키지" }),
];

beforeEach(() => {
  get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "admin/revenue") return { items: rows };
      if (path === "admin/revenue/services") return { items: [] };
      return { approvalWaiting: 0, processWaiting: 0 };
    },
  }));
});

afterEach(() => {
  cleanup();
  get.mockReset();
  vi.restoreAllMocks();
});

function Where() {
  const { search } = useLocation();
  return <output data-testid="where">{decodeURIComponent(search)}</output>;
}

async function renderAt(url = "/admin/revenue?from=2026-11-01&to=2026-11-30") {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[url]}>
        <RevenueAdmin />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("region", { name: "매출 및 결제 목록" });
}

const payers = () =>
  screen
    .queryAllByRole("cell", { name: /^결제자\d$/ })
    .map((c) => c.textContent);

const type = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "상세 검색" }), {
    target: { value },
  });

test.each([
  ["수강자명", "하늘", "결제자1"],
  ["주문번호", "20261102-xyz", "결제자2"],
  ["승인번호", "7788", "결제자3"],
  ["프로그램명", "수행평가", "결제자4"],
])("검색창 하나로 %s 을 찾고 입력하면 바로 바뀐다", async (_, term, payer) => {
  await renderAt();
  expect(payers()).toHaveLength(4);

  type(term);

  expect(payers()).toEqual([payer]);
  expect(screen.getByTestId("where").textContent).toContain(`q=${term}`);
});
