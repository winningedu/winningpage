// 매출 상세 줄의 매출조정, 매출취소 버튼과 조정 반영 표시, 항목별 집계 요약의 두 줄(REV-01#10.2, #16.1, #16.4, #16.5, REV-05#1.6).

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
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get },
}));

import RevenueAdmin from "@/pages/admin/revenue/RevenueAdmin";
import { MenuEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

const row = (id: number, patch: Record<string, unknown>) => ({
  order_item_id: id,
  order_id: `o-${id}`,
  paid_at: new Date().toISOString(),
  payer_name: `결제자${id}`,
  payer_email: null,
  payer_phone_masked: null,
  student_name: "학생",
  service_key: "goal",
  item_name: `상품${id}`,
  list_amount: 8000,
  discount_amount: 0,
  paid_amount: 8000,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: 8000,
  method: "카드",
  card_issuer_code: "41",
  approve_no: `A${id}`,
  easy_pay_provider: null,
  manual_refund_available: false,
  order_refunded_amount: 0,
  has_open_request: false,
  open_refund_request_id: null,
  has_ledger_row: false,
  has_cash_pending: false,
  has_live_pass: true,
  all_passes_revoked: false,
  max_refund_amount: 8000,
  status_word: "결제완료",
  status_partial: false,
  has_processing_manual_refund: false,
  processing_manual_refund_window_key: null,
  adjusted: false,
  settlement_status: "정산대기",
  ...patch,
});

const ITEMS = [
  row(1, {}),
  row(2, { adjusted: true, paid_amount: 6000 }),
  // 서버는 매출취소한 줄의 상태 말과 정산상태를 함께 "매출취소"로 준다(REV-01#12.11).
  row(3, {
    status_word: "매출취소",
    settlement_status: "매출취소",
    manual_refund_available: true,
  }),
];

let salesAdjustFails = false;

beforeEach(() => {
  salesAdjustFails = false;
  get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "admin/revenue") return { items: ITEMS };
      if (path === "admin/revenue/refunds") return { items: [] };
      if (path === "admin/revenue/services") return { items: [] };
      if (path === "admin/revenue/sales-adjustments") {
        if (salesAdjustFails) throw new Error("boom");
        return {
          adjustments: [
            { service_key: "goal", before_paid: 10000, after_paid: 8000 },
            { service_key: "goal", before_paid: 5000, after_paid: 5500 },
          ],
          // 주문 a 는 분류가 둘이라 두 줄로 온다.
          cancellations: [
            { order_id: "a", service_key: "goal", amount: 6000 },
            { order_id: "a", service_key: "diag", amount: 2000 },
            { order_id: "b", service_key: "goal", amount: 4000 },
            { order_id: "c", service_key: "goal", amount: 1000 },
          ],
        };
      }
      return { approvalWaiting: 0, processWaiting: 0 };
    },
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  get.mockReset();
});

function Where() {
  const { pathname, search } = useLocation();
  return <output aria-label="현재 주소">{pathname + search}</output>;
}

function renderScreen(canEditSalesAdjust: boolean) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MenuEditAccessProvider
        value={(key) => canEditSalesAdjust && key === "salesAdjust"}
      >
        <MemoryRouter>
          <RevenueAdmin />
          <Where />
        </MemoryRouter>
      </MenuEditAccessProvider>
    </QueryClientProvider>,
  );
}

const detailRow = (name: string) =>
  screen.getByText(name).closest("tr") as HTMLElement;

describe("줄의 매출조정, 매출취소 버튼(REV-01#16.1, #16.4)", () => {
  test("매출조정 수정 권한이 있으면 줄마다 상세, 매출조정, 매출취소 버튼이 있다", async () => {
    renderScreen(true);
    await screen.findByText("결제자1");

    const first = within(detailRow("결제자1"));
    expect(first.getByRole("button", { name: "상세" })).toBeInTheDocument();
    expect(first.getByRole("button", { name: "매출조정" })).toBeInTheDocument();
    expect(first.getByRole("button", { name: "매출취소" })).toBeInTheDocument();
  });

  test("매출조정 버튼은 그 주문번호를 채워 매출조정과 매출취소 화면으로 간다", async () => {
    renderScreen(true);
    await screen.findByText("결제자1");

    fireEvent.click(
      within(detailRow("결제자1")).getByRole("button", { name: "매출조정" }),
    );

    expect(screen.getByLabelText("현재 주소")).toHaveTextContent(
      "/admin/salesAdjust?q=o-1",
    );
  });

  test("매출취소 버튼도 같은 화면으로 간다", async () => {
    renderScreen(true);
    await screen.findByText("결제자2");

    fireEvent.click(
      within(detailRow("결제자2")).getByRole("button", { name: "매출취소" }),
    );

    expect(screen.getByLabelText("현재 주소")).toHaveTextContent(
      "/admin/salesAdjust?q=o-2",
    );
  });

  test("정산상태가 매출취소인 건에는 상세와 수동처리만 보인다", async () => {
    renderScreen(true);
    await screen.findByText("결제자3");

    const cancelled = within(detailRow("결제자3"));
    expect(cancelled.getByRole("button", { name: "상세" })).toBeInTheDocument();
    expect(cancelled.queryByRole("button", { name: "매출조정" })).toBeNull();
    expect(cancelled.queryByRole("button", { name: "매출취소" })).toBeNull();
  });

  test("매출조정 수정 권한이 없으면 두 버튼을 감춘다", async () => {
    renderScreen(false);
    await screen.findByText("결제자1");

    expect(screen.queryByRole("button", { name: "매출조정" })).toBeNull();
    expect(screen.queryByRole("button", { name: "매출취소" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "상세" })).toHaveLength(3);
  });
});

describe("조정 반영 표시(REV-01#16.5)", () => {
  test("매출조정이 반영된 건은 판매가 아래에 조정 반영을 적는다", async () => {
    renderScreen(false);
    await screen.findByText("결제자2");

    expect(
      within(detailRow("결제자2")).getByText("조정 반영"),
    ).toBeInTheDocument();
    expect(within(detailRow("결제자1")).queryByText("조정 반영")).toBeNull();
  });
});

describe("항목별 집계 요약의 매출조정, 매출취소 줄(REV-01#10.2)", () => {
  const summaryTable = () =>
    within(screen.getByRole("region", { name: "항목별 집계 요약" })).getByRole(
      "table",
    );

  const summaryRow = (label: string) =>
    within(summaryTable()).getByRole("row", { name: new RegExp(`^${label}`) });

  test("줄은 총 매출, 감면 적용, 환불 처리, 매출조정, 매출취소 순서다", async () => {
    renderScreen(false);
    await screen.findByText("결제자1");
    await waitFor(() => expect(summaryRow("매출취소")).toBeInTheDocument());

    const labels = within(summaryTable())
      .getAllByRole("row")
      .slice(1)
      .map((tr) => within(tr).getAllByRole("cell")[0]?.textContent);
    expect(labels).toEqual([
      "총 매출",
      "감면 적용",
      "환불 처리",
      "매출조정",
      "매출취소",
    ]);
  });

  test("매출취소는 명단에 올라간 건수와 결제 금액이고 매출조정은 건수와 조정 차액이다", async () => {
    renderScreen(false);
    await screen.findByText("결제자1");

    await waitFor(() =>
      expect(
        within(summaryRow("매출취소")).getByText("3건"),
      ).toBeInTheDocument(),
    );
    expect(
      within(summaryRow("매출취소")).getByText("13,000원"),
    ).toBeInTheDocument();
    expect(within(summaryRow("매출조정")).getByText("2건")).toBeInTheDocument();
    // (8000 - 10000) + (5500 - 5000) = -1500
    expect(
      within(summaryRow("매출조정")).getByText("-1,500원"),
    ).toBeInTheDocument();
  });

  test("명단을 읽지 못하면 두 줄을 그리지 않고 0으로 지어내지 않는다", async () => {
    salesAdjustFails = true;
    renderScreen(false);
    await screen.findByText("결제자1");

    expect(within(summaryTable()).getAllByRole("row")).toHaveLength(4);
    expect(within(summaryTable()).queryByText("매출취소")).toBeNull();
  });

  test("명단은 고른 기간의 시작과 끝으로 읽는다", async () => {
    renderScreen(false);
    await screen.findByText("결제자1");
    await waitFor(() => expect(summaryRow("매출취소")).toBeInTheDocument());

    const call = get.mock.calls.find(
      ([path]) => path === "admin/revenue/sales-adjustments",
    );
    if (!call) throw new Error("매출조정 집계를 읽지 않았습니다.");
    const { searchParams } = call[1] as {
      searchParams: { from: string; to: string };
    };
    expect(Date.parse(searchParams.from)).toBeLessThan(
      Date.parse(searchParams.to),
    );
  });
});
