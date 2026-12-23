// 매출 및 결제 화면의 URL 상태(from, to)와 보조 조회(환불 대기) 실패 처리.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());

vi.mock("@winning/core/time/zone.js", () => ({
  browserTimeZone: () => "Asia/Seoul",
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

import { ApiError } from "@/lib/http/client";
import { choosePeriod } from "@/pages/admin/revenue/periodPicker.testkit";
import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";

const item = (id: number, service: string, name: string) => ({
  order_item_id: id,
  order_id: `o-${id}`,
  paid_at: "2026-11-02T03:00:00Z",
  payer_name: name,
  payer_email: null,
  student_name: "학생",
  service_key: service,
  item_name: `${service} 상품`,
  list_amount: 1000,
  discount_amount: 0,
  paid_amount: 1000,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: 1000,
});

const failure = () =>
  new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "서버 오류" });

const routes: Record<string, () => unknown> = {};

function resetRoutes() {
  routes["admin/revenue"] = () => ({
    items: [item(1, "goal", "목표결제자"), item(2, "mentor", "멘토결제자")],
  });
  routes["admin/revenue/refunds"] = () => ({ items: [] });
  routes["admin/revenue/sales-adjustments"] = () => ({
    adjustments: [],
    cancellations: [],
  });
  routes["admin/revenue/services"] = () => ({
    items: [
      { key: "goal", label: "목표관리" },
      { key: "mentor", label: "콜멘토" },
    ],
  });
  routes["admin/revenue/pending"] = () => ({
    approvalWaiting: 3,
    processWaiting: 5,
  });
}

beforeEach(() => {
  resetRoutes();
  get.mockImplementation((path: string) => ({
    json: async () => routes[path]?.(),
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  get.mockReset();
  vi.restoreAllMocks();
});

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

function renderAt(url: string) {
  return render(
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
}

const where = () => screen.getByTestId("where").textContent;

const revenueCalls = () =>
  get.mock.calls.filter(([path]) => path === "admin/revenue");

test("기간 선택의 확인은 from, to 를 URL 에 쓴다", async () => {
  renderAt("/admin/revenue");
  await screen.findByText("목표결제자");

  choosePeriod("2026-11-01", "2026-11-30");
  expect(where()).toBe("/admin/revenue");

  fireEvent.click(screen.getByRole("button", { name: "확인" }));

  await waitFor(() =>
    expect(where()).toBe("/admin/revenue?from=2026-11-01&to=2026-11-30"),
  );
});

test("URL 의 from, to 로 새로고침하면 그 기간으로 조회한다", async () => {
  renderAt("/admin/revenue?from=2026-11-01&to=2026-11-30");

  expect(await screen.findByText("멘토결제자")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^기간 선택/ })).toHaveTextContent(
    "2026-11-01 ~ 2026-11-30",
  );
  expect(
    revenueCalls().some(
      ([, options]) =>
        options.searchParams.from === "2026-10-31T15:00:00.000Z" &&
        options.searchParams.to === "2026-11-30T15:00:00.000Z",
    ),
  ).toBe(true);
});

test("새로고침은 올해, 선택 기간, 전기를 다시 조회한다", async () => {
  renderAt("/admin/revenue?from=2025-01-01&to=2025-01-31");
  await screen.findByText("목표결제자");
  const before = revenueCalls().length;

  fireEvent.click(screen.getByRole("button", { name: "새로고침" }));

  await waitFor(() => expect(revenueCalls().length).toBe(before + 3));
});

test("환불 대기 건수를 대시보드에 보인다", async () => {
  renderAt("/admin/revenue");
  await screen.findByText("목표결제자");

  expect(get).toHaveBeenCalledWith(
    "admin/revenue/pending",
    expect.objectContaining({ signal: expect.anything() }),
  );
  expect(await screen.findByText("3건 대기")).toBeInTheDocument();
  expect(screen.getByText("5건 대기")).toBeInTheDocument();
});

test("환불 대기 조회가 실패하면 0 으로 두고 화면은 그대로다", async () => {
  routes["admin/revenue/pending"] = () => {
    throw failure();
  };
  renderAt("/admin/revenue");

  expect(await screen.findByText("목표결제자")).toBeInTheDocument();
  await waitFor(() =>
    expect(console.error).toHaveBeenCalledWith(
      "환불 대기 건수 조회 실패:",
      expect.anything(),
    ),
  );
});

test("환불 대장 조회가 실패하면 환불 0원 카드를 지어내지 않는다", async () => {
  routes["admin/revenue/refunds"] = () => {
    throw failure();
  };
  renderAt("/admin/revenue");

  expect(await screen.findByText("목표결제자")).toBeInTheDocument();
  expect(
    screen.queryByText("선택기간 환불(환불 완료)"),
  ).not.toBeInTheDocument();
});

test("행 조회가 실패하면 서버 메시지와 함께 알린다", async () => {
  routes["admin/revenue"] = () => {
    throw failure();
  };
  renderAt("/admin/revenue");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "조회에 실패했습니다: 서버 오류",
  );
});
