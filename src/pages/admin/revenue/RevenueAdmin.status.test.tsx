// 매출 상세의 상태 탭과 환불대기 줄의 승인하기(REV-01#12, #17). 결제대기는 뜻이 정해지지 않아 탭도 상태도 없다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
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
  ...patch,
});

const ITEMS = [
  row(1, {}),
  row(2, { order_refunded_amount: 3000, status_partial: true }),
  row(3, {
    status_word: "환불대기",
    has_open_request: true,
    open_refund_request_id: 77,
  }),
  row(4, { status_word: "환불대기", has_open_request: true }),
  row(5, { status_word: "환불완료" }),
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

describe("상세 상태 탭", () => {
  test("전체, 결제완료, 환불대기, 환불완료 탭이 건수와 함께 보이고 결제대기는 없다", async () => {
    renderScreen(true);

    expect(await screen.findByRole("tab", { name: "전체(5)" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "결제완료(2)" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "환불대기(2)" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "환불완료(1)" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: /결제대기/ })).toBeNull();
  });

  test("탭을 고르면 그 상태의 줄만 남는다", async () => {
    renderScreen(true);

    fireEvent.click(await screen.findByRole("tab", { name: "환불대기(2)" }));

    expect(screen.getByText("결제자3")).toBeVisible();
    expect(screen.getByText("결제자4")).toBeVisible();
    expect(screen.queryByText("결제자1")).toBeNull();
    expect(screen.queryByText("결제자5")).toBeNull();
  });

  test("환불대기는 빨간 글자다", async () => {
    renderScreen(true);

    expect(within(await rowOf("결제자3")).getByText("환불대기")).toHaveClass(
      "text-destructive",
    );
  });
});

describe("환불대기 줄의 승인하기", () => {
  test("학부모 승인이 끝난 열린 신청이 있는 줄에만, 환불처리 권한이 있을 때 보인다", async () => {
    renderScreen(true);

    expect(
      within(await rowOf("결제자3")).getByRole("button", { name: "승인하기" }),
    ).toBeVisible();
    // 학부모 승인을 기다리는 신청이 열려 있는 줄(남은 질문)은 만들지 않는다.
    expect(
      within(await rowOf("결제자4")).queryByRole("button", {
        name: "승인하기",
      }),
    ).toBeNull();
    expect(screen.getAllByRole("button", { name: "승인하기" })).toHaveLength(1);
    cleanup();

    renderScreen(false);
    expect(
      within(await rowOf("결제자3")).queryByRole("button", {
        name: "승인하기",
      }),
    ).toBeNull();
  });

  test("누르면 그 열린 신청을 실은 환불 금액 계산 창이 열린다", async () => {
    renderScreen(true);

    fireEvent.click(
      within(await rowOf("결제자3")).getByRole("button", { name: "승인하기" }),
    );

    expect(
      await screen.findByRole("heading", { name: "환불 금액 계산" }),
    ).toBeVisible();
    expect(get).toHaveBeenCalledWith(
      "admin/refund-requests/77",
      expect.anything(),
    );
  });
});
