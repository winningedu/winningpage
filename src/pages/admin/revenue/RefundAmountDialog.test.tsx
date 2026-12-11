// 환불 신청에서 연 환불 금액 계산 창(REV-01-2: #5 금액 조정, #7 환불 방법, #9 승인).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post },
}));

import { Toaster, toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import RefundAmountDialog from "./RefundAmountDialog";

const DETAIL = {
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
  account_rejected: false,
  order: {
    list_amount: 10000,
    discount_amount: 2000,
    amount: 8000,
    paid_at: "2026-12-01T01:00:00Z",
  },
};

let detail: Record<string, unknown> = DETAIL;

beforeEach(() => {
  detail = DETAIL;
  http.get.mockImplementation(() => ({ json: async () => detail }));
  http.post.mockImplementation(() => ({ json: async () => ({}) }));
});

afterEach(() => {
  toast.close();
  vi.clearAllMocks();
});

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RefundAmountDialog
        refundRequestId={7}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />
      <Toaster />
    </QueryClientProvider>,
  );
}

const approveButton = () =>
  screen.findByRole("button", { name: /환불 승인하기$/ });

function failApproval(status: number, code: string, message: string) {
  http.post.mockImplementation(() => ({
    json: async () => {
      throw new ApiError({ status, code, detail: message });
    },
  }));
}

describe("승인이 거절된 창(REV-01-2#9)", () => {
  test("서버가 처리하지 않은 창은 안내를 남기고 다시 누르지 못한다", async () => {
    failApproval(
      409,
      "WC036",
      "이미 처리된 신청입니다. 창을 다시 열어 주세요.",
    );
    renderDialog();

    fireEvent.click(await approveButton());

    expect(
      await within(screen.getByRole("dialog")).findByRole("alert"),
    ).toHaveTextContent("이미 처리된 신청입니다. 창을 다시 열어 주세요.");
    expect(await approveButton()).toBeDisabled();
  });

  test("결과를 알 수 없는 실패는 같은 창에서 다시 누를 수 있다", async () => {
    failApproval(502, "TOSS_OUTCOME_UNKNOWN", "결제사 응답을 받지 못했습니다.");
    renderDialog();

    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await approveButton()).toBeEnabled());
    expect(
      within(screen.getByRole("dialog")).queryByRole("alert"),
    ).not.toBeInTheDocument();
  });
});

describe("토스가 환불 계좌를 거절한 신청(REV-02#1)", () => {
  test("직접 받은 계좌를 넣어 카드 환불을 다시 보낸다", async () => {
    detail = { ...DETAIL, account_rejected: true };
    renderDialog();

    await screen.findByRole("combobox", { name: "환불 은행" });
    fireEvent.click(await approveButton());
    expect(
      screen.getByText("환불 계좌 정보를 모두 입력해주세요."),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("combobox", { name: "환불 은행" }), {
      target: { value: "88" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "환불 계좌번호" }), {
      target: { value: "110-123-456" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "예금주" }), {
      target: { value: "QA학부모" },
    });
    fireEvent.click(await approveButton());

    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    expect(http.post.mock.calls[0]?.[1]?.json).toEqual({
      refundRequestId: 7,
      account: { bank: "88", account: "110123456", holder: "QA학부모" },
    });
  });

  test("창에서 계좌가 거절되면 다시 읽어 계좌 입력과 현금 환급을 보인다", async () => {
    detail = { ...DETAIL, card_only: true };
    http.post.mockImplementation(() => ({
      json: async () => {
        detail = { ...DETAIL, account_rejected: true };
        throw new ApiError({
          status: 400,
          code: "REFUND_ACCOUNT_MISMATCH",
          detail: "환불 계좌가 거절되었습니다.",
        });
      },
    }));
    renderDialog();
    await approveButton();
    expect(screen.queryByRole("radio", { name: /현금 환급/ })).toBeNull();

    fireEvent.click(await approveButton());

    expect(
      await screen.findByRole("combobox", { name: "환불 은행" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: /현금 환급/ }),
    ).toBeInTheDocument();
  });
});
