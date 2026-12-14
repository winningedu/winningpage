// 매출 상세 줄의 수동처리 버튼과 상태 말(REV-01#12, #17).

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
  cash_allowed: true,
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
  row(1, { manual_refund_available: true }),
  row(2, {
    refunded_amount: 3000,
    revenue_status: "refunded",
    manual_refund_available: true,
    order_refunded_amount: 3000,
    status_partial: true,
  }),
  row(3, {
    refunded_amount: 8000,
    revenue_status: "refunded",
    status_word: "환불완료",
  }),
  row(4, {}),
];

beforeEach(() => {
  get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "admin/revenue") return { items: ITEMS };
      if (path === "admin/revenue/refunds") return { items: [] };
      if (path === "admin/revenue/sales-adjustments")
        return { adjustments: [], cancellations: [] };
      if (path === "admin/revenue/services") return { items: [] };
      if (path === "admin/manual-refunds/context") {
        return {
          available: true,
          max_refund: 8000,
          order_status: "paid",
          paid_at: "2026-12-01T01:00:00Z",
          list_amount: 8000,
          discount_amount: 0,
          amount: 8000,
          payer_name: "결제자1",
          student_name: "학생",
          payer_time_zone: "Asia/Seoul",
          time_zone_missing: false,
          today_in_payer_zone: "2026-12-08",
          paid_date_in_payer_zone: "2026-12-01",
          is_virtual_account: false,
          student_paid: false,
          refund_account_hint: null,
          has_live_pass: false,
          items: [],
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

function renderScreen(canEdit: boolean) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MenuEditAccessProvider
        value={(key) => canEdit && key === "refundRequests"}
      >
        <MemoryRouter>
          <RevenueAdmin />
        </MemoryRouter>
      </MenuEditAccessProvider>
    </QueryClientProvider>,
  );
}

const rowOf = async (name: string) =>
  (await screen.findByText(name)).closest("tr") as HTMLElement;

describe("매출 상세 줄", () => {
  test("수동처리는 열 수 있는 줄에서만 보이고 환불처리 권한이 없으면 보이지 않는다", async () => {
    renderScreen(true);

    expect(
      within(await rowOf("결제자1")).getByRole("button", { name: "수동처리" }),
    ).toBeVisible();
    expect(
      within(await rowOf("결제자3")).queryByRole("button", {
        name: "수동처리",
      }),
    ).not.toBeInTheDocument();
    cleanup();

    renderScreen(false);
    expect(
      within(await rowOf("결제자1")).queryByRole("button", {
        name: "수동처리",
      }),
    ).not.toBeInTheDocument();
  });

  test("상태 칸은 결제완료, 일부 환불 덧붙임, 환불완료를 보인다", async () => {
    renderScreen(true);

    expect(within(await rowOf("결제자1")).getByText("결제완료")).toBeVisible();
    const partial = within(await rowOf("결제자2"));
    expect(partial.getByText("결제완료")).toBeVisible();
    expect(partial.getByText("일부 환불")).toBeVisible();
    expect(within(await rowOf("결제자3")).getByText("환불완료")).toBeVisible();
  });

  test("수동처리를 누르면 그 주문의 환불 금액 계산 창이 열리고 닫으면 사라진다", async () => {
    renderScreen(true);

    fireEvent.click(
      within(await rowOf("결제자1")).getByRole("button", { name: "수동처리" }),
    );

    expect(
      await screen.findByRole("heading", { name: "환불 금액 계산" }),
    ).toBeVisible();
    expect(get).toHaveBeenCalledWith(
      "admin/manual-refunds/context",
      expect.objectContaining({ searchParams: { orderId: "o-1" } }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "뒤로가기" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});
