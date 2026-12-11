// 환불 창 머리와 결제 정보 줄, 거둘 이용권이 없는 수동처리(REV-01-2#2.1, #3.1, #10.10).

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
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post },
}));

vi.mock("@/lib/adminAccessLog", () => ({
  verifyAdminPassword: async () => ({ ok: true }),
  writeAdminAccessLog: async () => ({ ok: true }),
}));

import ManualRefundDialog from "@/pages/admin/revenue/ManualRefundDialog";
import RefundAmountDialog from "@/pages/admin/revenue/RefundAmountDialog";

const REQUEST_DETAIL = {
  id: 7,
  order_id: "o1",
  order_name: "학습진단 1개월",
  amount: 5000,
  reason: "단순 변심",
  status: "approved",
  approval_status: "approved",
  reject_reason: null,
  created_at: "2026-12-02T00:00:00Z",
  payer_name: "QA학부모",
  student_name: "QA학생",
  account_parent_named: false,
  payer_phone: null,
  card_only: false,
  adjusted: null,
  max_refund: 8000,
  provider_balance: null,
  sent_amount: null,
  amount_fixed: false,
  account_rejected: false,
  payer_account: null,
  order: {
    list_amount: 10000,
    discount_amount: 2000,
    amount: 8000,
    paid_at: "2026-12-01T01:00:00Z",
  },
};

const MANUAL_CONTEXT = {
  available: true,
  max_refund: 8000,
  order_status: "paid",
  paid_at: "2026-12-01T01:00:00Z",
  list_amount: 10000,
  discount_amount: 2000,
  amount: 8000,
  payer_name: "QA학부모",
  student_name: "QA학생",
  payer_time_zone: "Asia/Seoul",
  time_zone_missing: false,
  today_in_payer_zone: "2026-12-08",
  paid_date_in_payer_zone: "2026-12-01",
  is_virtual_account: false,
  student_paid: false,
  refund_account_hint: null,
  has_live_pass: true,
  cash_allowed: true,
  items: [
    {
      order_item_id: 11,
      name: "[이용권] 학습진단",
      live: true,
      revoked: false,
      components: [],
    },
    {
      order_item_id: 13,
      name: "[이용권] 이미 거둠",
      live: false,
      revoked: true,
      components: [],
    },
  ],
};

const QUOTE = {
  calculated: 6000,
  final: 6000,
  clamped_reason: null,
  max_refund: 8000,
};

let manualContext: Record<string, unknown> = MANUAL_CONTEXT;

beforeEach(() => {
  manualContext = MANUAL_CONTEXT;
  http.get.mockImplementation((path: string) => ({
    json: async () => {
      if (path.endsWith("/context")) return manualContext;
      if (path.includes("quote")) return QUOTE;
      return REQUEST_DETAIL;
    },
  }));
  http.post.mockImplementation(() => ({
    json: async () => ({
      id: 5,
      source: "manual",
      status: "completed",
      amount: 6000,
    }),
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function wrap(children: ReactNode) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {children}
    </QueryClientProvider>,
  );
}

const renderRequestDialog = () =>
  wrap(
    <RefundAmountDialog
      refundRequestId={7}
      onClose={vi.fn()}
      onChanged={vi.fn()}
    />,
  );

const renderManualDialog = () =>
  wrap(
    <ManualRefundDialog
      orderId="ORD-1"
      onClose={vi.fn()}
      onChanged={vi.fn()}
    />,
  );

/** 결제 정보 구역의 줄 이름을 위에서 아래로 적고, 나눔선 자리는 "나눔선" 으로 적는다. */
function paymentLayout() {
  const section = screen.getByRole("heading", { name: "결제 정보" })
    .parentElement as HTMLElement;
  return [...(section.querySelector("dl")?.children ?? [])].map((child) =>
    child.getAttribute("data-slot") === "separator"
      ? "나눔선"
      : (child.querySelector("dt")?.textContent ?? ""),
  );
}

describe("환불 신청에서 연 창", () => {
  test("머리에 취소 상품 1을 보이고 숫자는 빨간 글자다(REV-01-2#2.1)", async () => {
    renderRequestDialog();

    const heading = await screen.findByRole("heading", { name: /취소 상품/ });

    expect(heading).toHaveTextContent("취소 상품 1");
    expect(within(heading).getByText("1")).toHaveClass("text-destructive");
  });

  test("결제 정보 줄은 정상가, 할인가, 판매가이고 판매가 위에 나눔선이 있다(REV-01-2#3.1)", async () => {
    renderRequestDialog();
    await screen.findByRole("heading", { name: "결제 정보" });

    expect(paymentLayout()).toEqual(["정상가", "할인가", "나눔선", "판매가"]);
  });
});

describe("수동처리 창", () => {
  test("머리의 숫자는 고른 항목 수이고 빨간 글자다(REV-01-2#2.1)", async () => {
    renderManualDialog();

    const heading = await screen.findByRole("heading", { name: /취소 상품/ });
    expect(heading).toHaveTextContent("취소 상품 0");
    fireEvent.click(
      await screen.findByRole("checkbox", { name: "[이용권] 학습진단" }),
    );

    expect(heading).toHaveTextContent("취소 상품 1");
    expect(within(heading).getByText("1")).toHaveClass("text-destructive");
  });

  test("결제 정보 줄은 정상가, 할인가, 판매가이고 판매가 위에 나눔선이 있다(REV-01-2#3.1)", async () => {
    renderManualDialog();
    await screen.findByRole("heading", { name: "결제 정보" });

    expect(paymentLayout()).toEqual(["정상가", "할인가", "나눔선", "판매가"]);
  });

  test("거둘 이용권이 남지 않은 주문은 항목을 고르지 않고 금액만 돌려준다(REV-01-2#10.10)", async () => {
    manualContext = {
      ...MANUAL_CONTEXT,
      has_live_pass: false,
      items: [MANUAL_CONTEXT.items[1]],
    };
    renderManualDialog();

    fireEvent.change(await screen.findByLabelText("환불 사유"), {
      target: { value: "고객 전화 요청" },
    });
    const approve = await screen.findByRole("button", {
      name: /원 환불 수동처리$/,
    });
    await waitFor(() => expect(approve).toBeEnabled());
    fireEvent.click(approve);

    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(http.post.mock.calls[0]?.[1]).toMatchObject({
      json: { orderItemIds: [], amount: 6000 },
    });
  });
});
