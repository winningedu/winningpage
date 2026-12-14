// 매출 상세의 상태 탭과 환불대기 줄의 승인하기(REV-01#12, #17). 결제대기는 입금 전 가상계좌 주문이고 결제 일시가 비어 있다.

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
  listed_at: new Date().toISOString(),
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
  row(1, {}),
  row(2, { order_refunded_amount: 3000, status_partial: true }),
  row(3, {
    status_word: "환불대기",
    has_open_request: true,
    open_refund_request_id: 77,
  }),
  row(4, { status_word: "환불대기", has_open_request: true }),
  row(5, { status_word: "환불완료" }),
  // 입금 전 가상계좌. 결제 일시는 비고 주문을 만든 시각(listed_at)이 있다.
  row(6, {
    status_word: "결제대기",
    paid_at: null,
    method: "가상계좌",
    card_issuer_code: null,
    approve_no: null,
    list_amount: 7777,
    paid_amount: 7777,
    net_amount: 7777,
    max_refund_amount: 0,
  }),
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

function renderScreen(canEdit: boolean, url = "/") {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MenuEditAccessProvider
        value={(key) => canEdit && key === "refundRequests"}
      >
        <MemoryRouter initialEntries={[url]}>
          <RevenueAdmin />
        </MemoryRouter>
      </MenuEditAccessProvider>
    </QueryClientProvider>,
  );
}

const rowOf = async (name: string) =>
  (await screen.findByText(name)).closest("tr") as HTMLElement;

describe("상세 상태 탭", () => {
  test("REV-01#12.1: 전체, 결제대기, 결제완료, 환불대기, 환불완료 탭이 이 순서로 건수와 함께 보인다", async () => {
    renderScreen(true);

    expect(await screen.findByRole("tab", { name: "전체(6)" })).toBeVisible();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "전체(6)",
      "결제대기(1)",
      "결제완료(2)",
      "환불대기(2)",
      "환불완료(1)",
    ]);
  });

  test("REV-01#12.8: 결제대기 줄은 결제 일시 칸이 비고 버튼이 없다", async () => {
    renderScreen(true);

    fireEvent.click(await screen.findByRole("tab", { name: "결제대기(1)" }));
    const pendingRow = await rowOf("결제자6");

    expect(within(pendingRow).getByText("결제대기")).toBeVisible();
    expect(within(pendingRow).getAllByRole("cell")[0]).toHaveTextContent("-");
    expect(within(pendingRow).queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByText("결제자1")).toBeNull();
  });

  test("REV-01#12.8: 결제일 기간은 결제대기 줄의 주문을 만든 시각으로 자른다", async () => {
    const today = new Intl.DateTimeFormat("en-CA").format(new Date());
    renderScreen(true, `/?paidFrom=${today}&paidTo=${today}`);
    expect(await rowOf("결제자6")).toBeVisible();
    cleanup();

    renderScreen(true, "/?paidFrom=2020-01-01&paidTo=2020-01-02");
    await screen.findByText("조건에 맞는 매출 내역이 없습니다.");
    expect(screen.queryByText("결제자6")).toBeNull();
  });

  test("REV-01#12.9: 결제대기 줄은 전체 요약과 기간별 요약에 세지 않는다", async () => {
    renderScreen(true);
    await screen.findByText("결제자6");

    const overview = screen.getByRole("region", { name: "전체 요약" });
    expect(overview).toHaveTextContent("연간40,000원");
    expect(overview).not.toHaveTextContent("7,777");
    expect(
      screen.getByRole("region", { name: "기간별 요약" }),
    ).not.toHaveTextContent("7,777");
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
