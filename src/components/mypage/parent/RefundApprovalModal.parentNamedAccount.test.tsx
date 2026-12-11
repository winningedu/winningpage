// 학부모 환불 확인: 학생이 결제한 가상계좌 주문이면 학부모 명의 계좌 표시를 확인하고 바꿀 수 있다.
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

import RefundApprovalModal from "@/components/mypage/parent/RefundApprovalModal";

const REQUEST = {
  id: 7,
  order_id: "order_1",
  order_name: "위닝 목표관리",
  amount: 900,
  gross_amount: 1000,
  reason: "단순 변심",
};

const OPTION = "학생 명의 계좌가 없어요";

function renderModal(
  props: {
    request?: Record<string, unknown>;
    studentPaid?: boolean;
    virtualAccount?: Record<string, unknown> | null;
  } = {},
) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundApprovalModal
        open
        request={{ ...REQUEST, ...props.request }}
        virtualAccount={props.virtualAccount ?? { bank: "20" }}
        studentPaid={props.studentPaid ?? true}
        onClose={() => {}}
        onResponded={() => {}}
      />
    </QueryClientProvider>,
  );
}

function fillAccount() {
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "20" } });
  fireEvent.change(screen.getByPlaceholderText(/계좌번호/), {
    target: { value: "110123456789" },
  });
  fireEvent.change(screen.getByPlaceholderText("예금주명"), {
    target: { value: "김학부모" },
  });
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/order-items")
      return { items: [{ id: 1, product_id: null }] };
    if (path === "mypage/bundle-items") return { items: [] };
    throw new Error(`unexpected ${path}`);
  });
  mocks.post.mockResolvedValue({
    id: 7,
    status: "requested",
    approval_status: "approved",
  });
});

describe("RefundApprovalModal 학부모 명의 계좌", () => {
  it("학생이 표시한 신청은 라벨을 보이고 선택이 켜져 있으며 승인할 때 표시와 계좌를 보낸다", async () => {
    renderModal({ request: { account_parent_named: true } });

    expect(await screen.findByText("학부모 명의 계좌")).toBeInTheDocument();
    expect(screen.getByLabelText(OPTION)).toBeChecked();
    fillAccount();
    fireEvent.click(screen.getByRole("button", { name: "환불 승인" }));

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "mypage/refund-response",
      expect.objectContaining({
        json: {
          refund_request_id: 7,
          approve: true,
          refund_bank: "20",
          refund_account: "110123456789",
          refund_holder: "김학부모",
          account_parent_named: true,
        },
      }),
    );
  });

  it("학부모가 선택을 끄면 거짓으로 보내 학생이 표시한 값을 바꾼다", async () => {
    renderModal({ request: { account_parent_named: true } });
    fireEvent.click(await screen.findByLabelText(OPTION));
    fillAccount();

    fireEvent.click(screen.getByRole("button", { name: "환불 승인" }));

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "mypage/refund-response",
      expect.objectContaining({
        json: expect.objectContaining({ account_parent_named: false }),
      }),
    );
  });

  it("학부모가 선택을 켜면 참으로 보낸다", async () => {
    renderModal();
    expect(screen.queryByText("학부모 명의 계좌")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByLabelText(OPTION));
    fillAccount();

    fireEvent.click(screen.getByRole("button", { name: "환불 승인" }));

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "mypage/refund-response",
      expect.objectContaining({
        json: expect.objectContaining({ account_parent_named: true }),
      }),
    );
  });

  it("학생이 결제한 주문이 아니면 선택지도 표시도 없다", async () => {
    renderModal({ studentPaid: false });
    await screen.findByText("위닝 목표관리");
    expect(screen.queryByLabelText(OPTION)).not.toBeInTheDocument();
    fillAccount();

    fireEvent.click(screen.getByRole("button", { name: "환불 승인" }));

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    const [, init] = mocks.post.mock.calls[0] as [string, { json: object }];
    expect(init.json).not.toHaveProperty("account_parent_named");
  });
});
