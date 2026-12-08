// 수동처리 환불 창(REV-01-2 수동 모드: #2 취소 상품, #4 환불 정보, #5 매출조정, #7 환불 방법, #9 요청일과 승인).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post },
}));

import { Toaster, toast } from "@/components/ui/toast";
import ManualRefundDialog from "./ManualRefundDialog";

const CONTEXT = {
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
  items: [
    {
      order_item_id: 11,
      name: "[이용권] 학습진단",
      live: true,
      revoked: false,
    },
    {
      order_item_id: 12,
      name: "[이용권] 성장설계",
      live: true,
      revoked: false,
    },
    {
      order_item_id: 13,
      name: "[이용권] 이미 거둠",
      live: false,
      revoked: true,
    },
  ],
};

const QUOTE = {
  calculated: 6000,
  final: 6000,
  clamped_reason: null,
  max_refund: 8000,
};

let context: Record<string, unknown> = CONTEXT;
let quote: Record<string, unknown> = QUOTE;

beforeEach(() => {
  context = CONTEXT;
  quote = QUOTE;
  http.get.mockImplementation((path: string) => ({
    json: async () => (path.endsWith("/context") ? context : quote),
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
  toast.close();
  http.get.mockReset();
  http.post.mockReset();
});

function renderDialog() {
  const onClose = vi.fn();
  const onChanged = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ManualRefundDialog
        orderId="ORD-1"
        onClose={onClose}
        onChanged={onChanged}
      />
      <Toaster />
    </QueryClientProvider>,
  );
  return { onClose, onChanged };
}

const toastTitle = () =>
  waitFor(() => {
    const title = document.querySelector('[data-slot="toast-title"]');
    if (!title) throw new Error("토스트가 아직 없다");
    return title;
  });

const approveButton = (label: RegExp = /원 환불 수동처리$/) =>
  screen.findByRole("button", { name: label });

async function chooseItem(name: string) {
  fireEvent.click(await screen.findByRole("checkbox", { name }));
}

async function writeReason(text = "고객 전화 요청") {
  fireEvent.change(await screen.findByLabelText("환불 사유"), {
    target: { value: text },
  });
}

describe("수동처리 창 취소 상품과 승인", () => {
  test("주문 항목마다 체크 칸이 있고 머리의 숫자는 고른 항목 수이며 이미 거둔 항목도 고를 수 있다", async () => {
    renderDialog();

    const heading = await screen.findByRole("heading", { name: /취소 상품/ });
    expect(heading).toHaveTextContent("취소 상품 0");
    await chooseItem("[이용권] 학습진단");
    await chooseItem("[이용권] 이미 거둠");

    expect(heading).toHaveTextContent("취소 상품 2");
  });

  test("이용권이 남은 주문은 항목을 고르기 전까지 승인 버튼이 막히고, 고르면 견적 금액이 버튼에 뜬다", async () => {
    renderDialog();
    await writeReason();

    expect(await approveButton(/수동처리$/)).toBeDisabled();

    await chooseItem("[이용권] 학습진단");

    const button = await approveButton();
    await waitFor(() =>
      expect(button).toHaveTextContent("6,000원 환불 수동처리"),
    );
    expect(button).toBeEnabled();
    expect(http.get).toHaveBeenCalledWith(
      "admin/manual-refunds/quote",
      expect.objectContaining({
        searchParams: {
          orderId: "ORD-1",
          orderItemIds: "11",
          requestDate: "2026-12-08",
        },
      }),
    );
  });

  test("환불 사유를 비우고 누르면 처리하지 않고 안내한다", async () => {
    renderDialog();
    await chooseItem("[이용권] 학습진단");
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );

    fireEvent.click(await approveButton());

    expect(await screen.findByText("환불 사유를 입력해주세요.")).toBeVisible();
    expect(http.post).not.toHaveBeenCalled();
  });

  test("카드 환불 승인은 창 키와 고른 항목, 요청일을 보내고 완료 문구를 띄운 뒤 닫는다", async () => {
    const { onChanged, onClose } = renderDialog();
    await chooseItem("[이용권] 학습진단");
    await writeReason();
    await waitFor(async () =>
      expect(await approveButton()).toHaveTextContent("6,000원"),
    );

    fireEvent.click(await approveButton());

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(http.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: {
          windowKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
          orderId: "ORD-1",
          orderItemIds: [11],
          kind: "general",
          method: "card",
          amount: 6000,
          adjusted: false,
          reason: "고객 전화 요청",
          requestDate: "2026-12-08",
        },
      }),
    );
    expect(await toastTitle()).toHaveTextContent(
      "토스페이먼츠 API로 환불 요청이 전송되어 처리가 완료되었습니다.",
    );
    expect(onClose).toHaveBeenCalled();
  });

  test("뒤로가기는 처리하지 않고 닫는다", async () => {
    const { onClose } = renderDialog();

    fireEvent.click(await screen.findByRole("button", { name: "뒤로가기" }));

    expect(onClose).toHaveBeenCalled();
    expect(http.post).not.toHaveBeenCalled();
  });
});
