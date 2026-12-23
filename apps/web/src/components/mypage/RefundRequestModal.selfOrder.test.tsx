// 학생이 본인 이름으로 결제한(self) 가상계좌 주문의 환불: 학생이 직접 환불계좌를 넣어 신청한다. 다른 주문에는 학생 계좌 칸이 없다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  json:
    (fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await fn(...args)),
    }),
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: mocks.json((...args) => mocks.get(...args)),
    post: mocks.json((...args) => mocks.post(...args)),
  },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
}));

import RefundRequestModal from "@/components/mypage/RefundRequestModal";

const VIRTUAL = { bank: "신한", accountNumber: "110000" };
const SELF_ORDER = {
  id: "order_1",
  order_name: "위닝 목표관리",
  amount: 1000,
  approval_method: "self",
  virtual_account: VIRTUAL,
};

const QUOTE = {
  refund_amount: 900,
  fee_amount: 100,
  gross_amount: 1000,
  policy_code: "before_start",
  scope: "order",
  coupon_restore: false,
  lines: [
    {
      order_item_id: 1,
      item_name: "위닝 목표관리",
      paid_allocated: 1000,
      refund: 900,
    },
  ],
};

const BUTTON = /^환불( 요청)? 하기$/;

function renderModal(
  order: Record<string, unknown>,
  props: { asStudent?: boolean; payerIsParent?: boolean } = { asStudent: true },
) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundRequestModal
        open
        order={order as never}
        {...props}
        onClose={() => {}}
        onSubmitted={() => {}}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/refund-quote") return QUOTE;
    if (path === "mypage/order-items")
      return { items: [{ id: 1, product_id: null }] };
    if (path === "mypage/bundle-items") return { items: [] };
    throw new Error(`unexpected ${path}`);
  });
  mocks.post.mockResolvedValue({
    id: 7,
    order_id: "order_1",
    status: "approved",
    approval_status: "approved",
  });
});

describe("RefundRequestModal 학생 본인 결제 가상계좌 주문", () => {
  it("학생이 환불계좌를 채워야 신청할 수 있고 계좌를 함께 보낸다", async () => {
    renderModal(SELF_ORDER);
    fireEvent.click(await screen.findByLabelText("단순 변심"));
    expect(screen.getByRole("button", { name: BUTTON })).toBeDisabled();

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "20" },
    });
    fireEvent.change(screen.getByPlaceholderText(/계좌번호/), {
      target: { value: "110-123-456789" },
    });
    fireEvent.change(screen.getByPlaceholderText("예금주명"), {
      target: { value: "김학생" },
    });
    const button = screen.getByRole("button", { name: BUTTON });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "mypage/refund-request",
      expect.objectContaining({
        json: {
          order_id: "order_1",
          reason: "단순 변심",
          refund_bank: "20",
          refund_account: "110123456789",
          refund_holder: "김학생",
        },
      }),
    );
  });

  it("학부모가 결제한 주문과 학부모 동의 주문은 학생 화면에 계좌 칸이 없다", async () => {
    for (const approval_method of ["parent_pays", "consent_only"]) {
      const { unmount } = renderModal({ ...SELF_ORDER, approval_method });
      await screen.findByLabelText("단순 변심");
      expect(screen.queryByPlaceholderText("예금주명")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("본인 결제여도 카드 주문에는 계좌 칸이 없다", async () => {
    renderModal({ ...SELF_ORDER, virtual_account: null });
    await screen.findByLabelText("단순 변심");
    expect(screen.queryByPlaceholderText("예금주명")).not.toBeInTheDocument();
  });

  it("안내 문구가 학부모 확인이 아니라 바로 접수된다고 알려준다", async () => {
    renderModal(SELF_ORDER);
    await screen.findByLabelText("단순 변심");
    expect(screen.queryByText(/학부모님이 하셨어요/)).not.toBeInTheDocument();
    expect(
      screen.getByText("환불 요청을 보내면 바로 접수돼요."),
    ).toBeInTheDocument();
  });

  // 학부모가 본인 몫을 직접 결제한 주문(self)은 결제자가 학부모라 학생 명의 계좌 선택이 없고, 학부모가 계좌를 바로 넣어 신청한다.
  it("학부모 본인 결제 가상계좌 주문은 학생 명의 계좌 선택 없이 계좌 칸이 있다", async () => {
    renderModal(SELF_ORDER, { payerIsParent: true });
    await screen.findByLabelText("단순 변심");

    expect(screen.getByPlaceholderText("예금주명")).toBeInTheDocument();
    expect(
      screen.queryByLabelText("학생 명의 계좌가 없어요"),
    ).not.toBeInTheDocument();
  });
});
