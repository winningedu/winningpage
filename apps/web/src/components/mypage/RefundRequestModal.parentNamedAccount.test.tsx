// 학생이 결제한 가상계좌 주문의 환불: "학생 명의 계좌 없음" 선택은 학부모 명의 계좌 신청으로 표시해 보낸다.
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
import { ApiError } from "@/lib/http/client";

const VIRTUAL = { bank: "신한", accountNumber: "110000" };
const STUDENT_PAID = {
  id: "order_1",
  order_name: "위닝 목표관리",
  amount: 1000,
  approval_method: "consent_only",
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

const OPTION = "학생 명의 계좌가 없어요";
const BUTTON = /^환불( 요청)? 하기$/;

function renderModal(
  order: Record<string, unknown>,
  props: { asStudent?: boolean } = {},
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
        asStudent={props.asStudent ?? false}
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
    status: "requested",
    approval_status: "requested",
  });
});

async function pickReasonAndSubmit() {
  fireEvent.click(await screen.findByLabelText("단순 변심"));
  const button = screen.getByRole("button", { name: BUTTON });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

describe("RefundRequestModal 학부모 명의 계좌", () => {
  it("학생이 결제한 가상계좌 주문에서 학생이 고르면 계좌 없이 표시만 보낸다", async () => {
    renderModal(STUDENT_PAID, { asStudent: true });
    fireEvent.click(await screen.findByLabelText(OPTION));

    await pickReasonAndSubmit();

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "mypage/refund-request",
      expect.objectContaining({
        json: {
          order_id: "order_1",
          reason: "단순 변심",
          account_parent_named: true,
        },
      }),
    );
  });

  it("학부모가 고르면 학부모 명의 계좌를 채워야 신청할 수 있고 표시와 계좌를 함께 보낸다", async () => {
    renderModal({
      ...STUDENT_PAID,
      virtual_account: { bank: "", accountNumber: "" },
    });
    fireEvent.click(await screen.findByLabelText(OPTION));
    fireEvent.click(await screen.findByLabelText("단순 변심"));
    expect(screen.getByRole("button", { name: BUTTON })).toBeDisabled();

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "20" },
    });
    fireEvent.change(screen.getByPlaceholderText(/계좌번호/), {
      target: { value: "110-123-456789" },
    });
    fireEvent.change(screen.getByPlaceholderText("예금주명"), {
      target: { value: "김학부모" },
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
          refund_holder: "김학부모",
          account_parent_named: true,
        },
      }),
    );
  });

  it("고르지 않으면 표시를 보내지 않는다", async () => {
    renderModal(STUDENT_PAID, { asStudent: true });
    await screen.findByLabelText(OPTION);

    await pickReasonAndSubmit();

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    const [, init] = mocks.post.mock.calls[0] as [string, { json: object }];
    expect(init.json).not.toHaveProperty("account_parent_named");
  });

  it("학부모가 결제한 주문과 카드 주문에는 선택지가 없다", async () => {
    const { unmount } = renderModal(
      { ...STUDENT_PAID, approval_method: "parent_pays" },
      { asStudent: true },
    );
    await screen.findByLabelText("단순 변심");
    expect(screen.queryByLabelText(OPTION)).not.toBeInTheDocument();
    unmount();

    renderModal(
      { ...STUDENT_PAID, virtual_account: null },
      { asStudent: true },
    );
    await screen.findByLabelText("단순 변심");
    expect(screen.queryByLabelText(OPTION)).not.toBeInTheDocument();
  });

  it("학생이 본인 이름으로 결제한 가상계좌 주문을 학부모 화면으로 열면 선택지가 있고 학부모 명의 계좌와 표시를 함께 보낸다", async () => {
    renderModal({ ...STUDENT_PAID, approval_method: "self" });
    fireEvent.click(await screen.findByLabelText(OPTION));

    expect(
      screen.getByText(
        "학부모님 명의 계좌를 입력해 주세요. 운영팀이 예금주를 확인하고 직접 송금해요.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "학부모님 명의 계좌로 환불받아요. 학부모님이 환불을 승인할 때 계좌를 입력해요.",
      ),
    ).not.toBeInTheDocument();

    fireEvent.click(await screen.findByLabelText("단순 변심"));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "20" },
    });
    fireEvent.change(screen.getByPlaceholderText(/계좌번호/), {
      target: { value: "110-123-456789" },
    });
    fireEvent.change(screen.getByPlaceholderText("예금주명"), {
      target: { value: "김학부모" },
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
          refund_holder: "김학부모",
          account_parent_named: true,
        },
      }),
    );
  });

  it("학생이 본인 이름으로 결제한 카드 주문에는 선택지가 없다", async () => {
    renderModal({
      ...STUDENT_PAID,
      approval_method: "self",
      virtual_account: null,
    });
    await screen.findByLabelText("단순 변심");
    expect(screen.queryByLabelText(OPTION)).not.toBeInTheDocument();
  });

  it("서버가 WC131 로 거부하면 안내 문구를 보인다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code: "WC131", detail: "x" }),
    );
    renderModal(STUDENT_PAID, { asStudent: true });
    fireEvent.click(await screen.findByLabelText(OPTION));

    await pickReasonAndSubmit();

    expect(
      await screen.findByText(
        "학생 명의 계좌가 없다는 선택은 학생이 결제한 가상계좌 주문에만 할 수 있어요.",
      ),
    ).toBeInTheDocument();
  });
});
