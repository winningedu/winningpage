// 매출 상세 줄의 처리 중 수동처리(REV-01#17): 처리 중 표시, 다시 시도, 실패로 닫기.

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
const post = vi.hoisted(() => vi.fn());

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get, post },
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

const WINDOW_KEY = "6f1c1c0e-4b53-4d0e-9a53-0d0f4a6f3b21";

const STORED = {
  id: 7,
  status: "processing",
  amount: 12000,
  refund_kind: "legal_guardian_cancel",
  refund_method: "카드취소",
  request_date: "2026-12-08",
  reason: "고객 요청",
  order_id: "o-1",
  refund_bank: null,
  refund_account: null,
  refund_holder: null,
};

const ITEMS = [
  row(1, {
    manual_refund_available: false,
    has_processing_manual_refund: true,
    processing_manual_refund_window_key: "6f1c1c0e-4b53-4d0e-9a53-0d0f4a6f3b21",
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
      if (path === `admin/manual-refunds/${WINDOW_KEY}`) return STORED;
      return { approvalWaiting: 0, processWaiting: 0 };
    },
  }));
  post.mockReturnValue({
    json: async () => ({
      id: 1,
      source: "manual",
      status: "completed",
      amount: 8000,
    }),
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  get.mockReset();
  post.mockReset();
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

describe("처리 중 수동처리", () => {
  test("권한이 있으면 처리 중 버튼이 보이고 상태 말은 결제완료 그대로다", async () => {
    renderScreen(true);
    const line = within(await rowOf("결제자1"));
    expect(line.getByRole("button", { name: "처리 중" })).toBeVisible();
    expect(line.getByText("결제완료")).toBeVisible();
    expect(line.queryByRole("button", { name: "수동처리" })).toBeNull();
  });

  test("권한이 없으면 처리 중 글자만 보이고 누를 수 없다", async () => {
    renderScreen(false);
    const line = within(await rowOf("결제자1"));
    expect(line.getByText("처리 중")).toBeVisible();
    expect(line.queryByRole("button", { name: "처리 중" })).toBeNull();
  });

  test("처리 중을 누르면 다시 시도와 실패로 닫기가 보인다", async () => {
    renderScreen(true);
    fireEvent.click(
      within(await rowOf("결제자1")).getByRole("button", { name: "처리 중" }),
    );
    expect(
      await screen.findByRole("button", { name: "다시 시도" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "실패로 닫기" })).toBeVisible();
  });

  test("처리 중을 누르면 저장된 금액, 종류, 방법, 사유, 요청일을 보인다", async () => {
    renderScreen(true);
    fireEvent.click(
      within(await rowOf("결제자1")).getByRole("button", { name: "처리 중" }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("12,000원")).toBeVisible();
    expect(dialog.getByText("법정대리인 취소")).toBeVisible();
    expect(dialog.getByText("카드취소")).toBeVisible();
    expect(dialog.getByText("고객 요청")).toBeVisible();
    expect(dialog.getByText("2026-12-08")).toBeVisible();
    expect(get).toHaveBeenCalledWith(
      `admin/manual-refunds/${WINDOW_KEY}`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  test("저장된 줄을 읽지 못하면 값을 보이지 않고 오류를 보인다", async () => {
    const base = get.getMockImplementation() as (p: string) => unknown;
    get.mockImplementation((path: string) =>
      path === `admin/manual-refunds/${WINDOW_KEY}`
        ? {
            json: async () => {
              throw new Error("boom");
            },
          }
        : base(path),
    );
    renderScreen(true);
    fireEvent.click(
      within(await rowOf("결제자1")).getByRole("button", { name: "처리 중" }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    expect(
      await dialog.findByText("저장된 환불 내용을 불러오지 못했습니다."),
    ).toBeVisible();
    expect(dialog.queryByText("고객 요청")).toBeNull();
  });

  test("다시 시도는 창 키로 resume 을 부른다", async () => {
    renderScreen(true);
    fireEvent.click(
      within(await rowOf("결제자1")).getByRole("button", { name: "처리 중" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "다시 시도" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        "admin/manual-refunds/6f1c1c0e-4b53-4d0e-9a53-0d0f4a6f3b21/resume",
      ),
    );
  });

  test("실패로 닫기는 창 키로 fail-after-lookup 을 부른다", async () => {
    renderScreen(true);
    fireEvent.click(
      within(await rowOf("결제자1")).getByRole("button", { name: "처리 중" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "실패로 닫기" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        "admin/manual-refunds/6f1c1c0e-4b53-4d0e-9a53-0d0f4a6f3b21/fail-after-lookup",
      ),
    );
  });
});
