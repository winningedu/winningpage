// 기간별 요약 카드의 전기 대비 증감(U2).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());

vi.mock("@winning/core/time/zone.js", () => ({
  browserTimeZone: () => "Asia/Seoul",
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

// 12/01~12/17(서울)의 전기는 11/14~11/30 이다.
const PREVIOUS = {
  from: "2026-11-13T15:00:00.000Z",
  to: "2026-11-30T15:00:00.000Z",
};

const item = (id: number, service: string, amount: number) => ({
  order_item_id: id,
  order_id: `o-${id}`,
  paid_at: "2026-11-20T03:00:00Z",
  listed_at: "2026-11-20T03:00:00Z",
  payer_name: `결제자${id}`,
  payer_email: null,
  student_name: `학생${id}`,
  service_key: service,
  item_name: `${service} 상품`,
  list_amount: amount,
  discount_amount: 0,
  paid_amount: amount,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: amount,
  status_word: "결제완료",
  settlement_status: "정산대기",
});

let previousRows: unknown[] = [];
let previousFailure: "rows" | "refunds" | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
  previousRows = [item(3, "goal", 1000), item(4, "diag", 1000)];
  previousFailure = null;
  get.mockImplementation(
    (path: string, options?: { searchParams: { from: string } }) => ({
      json: async () => {
        const previous = options?.searchParams?.from === PREVIOUS.from;
        if (path === "admin/revenue") {
          if (previous && previousFailure === "rows") throw new Error("boom");
          return {
            items: previous
              ? previousRows
              : [item(1, "goal", 3000), item(2, "diag", 1000)],
          };
        }
        if (path === "admin/revenue/refunds") {
          if (previous && previousFailure === "refunds")
            throw new Error("boom");
          return { items: [] };
        }
        if (path === "admin/revenue/sales-adjustments")
          return { adjustments: [], cancellations: [] };
        if (path === "admin/revenue/services")
          return { items: [{ key: "goal", label: "목표관리" }] };
        return { approvalWaiting: 0, processWaiting: 0 };
      },
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  get.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderScreen() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter
        initialEntries={["/admin/revenue?from=2026-12-01&to=2026-12-17"]}
      >
        <RevenueAdmin />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const card = (label: string) =>
  within(screen.getByRole("region", { name: "기간별 요약" }))
    .getByText(label)
    .closest('[data-slot="card"]') as HTMLElement;

const previousCalls = (path: string) =>
  get.mock.calls.filter(
    ([called, options]) =>
      called === path && options?.searchParams?.from === PREVIOUS.from,
  );

test("전기 11/14~11/30 을 같은 두 조회로 받아 카드에 증감을 인쇄에서 빼고 보인다", async () => {
  renderScreen();

  const change = await screen.findByText("+100%", {
    selector: '[data-slot="card"]:first-child *',
  });
  expect(change).toHaveClass("print:hidden", "text-muted-foreground");
  expect(card("선택기간 순매출")).toHaveTextContent("+100%");
  expect(card("선택기간 환불(환불 완료)")).toHaveTextContent("0원-");
  for (const path of ["admin/revenue", "admin/revenue/refunds"])
    expect(previousCalls(path)[0]?.[1].searchParams).toEqual(PREVIOUS);
});

test("상품 필터는 전기에도 같게 건다", async () => {
  renderScreen();
  await screen.findByRole("option", { name: "목표관리" });

  fireEvent.change(screen.getByRole("combobox", { name: "상품별" }), {
    target: { value: "goal" },
  });

  await waitFor(() =>
    expect(card("선택기간 정상가")).toHaveTextContent("3,000원+200%"),
  );
});

test.each(["rows", "refunds"] as const)(
  "전기 조회(%s)가 실패하면 증감을 숨기고 카드는 그대로 보인다",
  async (failure) => {
    previousFailure = failure;
    renderScreen();

    await screen.findByRole("region", { name: "매출 및 결제 목록" });
    await waitFor(() => {
      expect(previousCalls("admin/revenue")).toHaveLength(1);
      expect(previousCalls("admin/revenue/refunds")).toHaveLength(1);
    });
    expect(card("선택기간 정상가")).toHaveTextContent("4,000원");
    expect(card("선택기간 정상가")).not.toHaveTextContent("%");
    expect(screen.queryByRole("alert")).toBeNull();
  },
);

test("새로고침은 전기도 다시 받는다", async () => {
  renderScreen();
  await waitFor(() =>
    expect(card("선택기간 정상가")).toHaveTextContent("+100%"),
  );

  previousRows = [item(3, "goal", 8000)];
  fireEvent.click(screen.getByRole("button", { name: "새로고침" }));

  await waitFor(() =>
    expect(card("선택기간 정상가")).toHaveTextContent("-50%"),
  );
});

test("같은 기간을 다시 확인하면 전기도 다시 받는다", async () => {
  renderScreen();
  await waitFor(() =>
    expect(card("선택기간 정상가")).toHaveTextContent("+100%"),
  );

  previousRows = [item(3, "goal", 8000)];
  fireEvent.click(screen.getByRole("button", { name: /^기간 선택/ }));
  fireEvent.click(screen.getByRole("button", { name: "확인" }));

  await waitFor(() =>
    expect(card("선택기간 정상가")).toHaveTextContent("-50%"),
  );
});
