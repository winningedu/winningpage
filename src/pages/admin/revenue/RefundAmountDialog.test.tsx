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
