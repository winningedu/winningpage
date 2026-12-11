// 학부모 환불계좌 입력: 닫힌 주문에 들어온 가상계좌 입금의 시스템 환불 신청에 환불계좌를 넣는다(사용자 결정 2026-12-07).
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

import RefundAccountModal from "@/components/mypage/parent/RefundAccountModal";
import { ApiError } from "@/lib/http/client";

const REQUEST = { id: 7, order_name: "위닝 목표관리" };

function renderModal(
  props: { studentPaid?: boolean; onSaved?: () => void } = {},
) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundAccountModal
        open
        request={REQUEST}
        studentPaid={props.studentPaid ?? false}
        onClose={() => {}}
        onSaved={props.onSaved ?? (() => {})}
      />
    </QueryClientProvider>,
  );
}

function fillAccount() {
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "20" } });
  fireEvent.change(screen.getByPlaceholderText(/계좌번호/), {
    target: { value: "110-123-456789" },
  });
  fireEvent.change(screen.getByPlaceholderText("예금주명"), {
    target: { value: "김학부모" },
  });
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.post.mockResolvedValue({ id: 7, status: "approved" });
});

describe("RefundAccountModal", () => {
  it("주문명 제목은 잘리지 않고 줄바꿈된다", async () => {
    renderModal();

    const title = await screen.findByText("위닝 목표관리", { selector: "p" });
    expect(title).not.toHaveClass("truncate");
    expect(title).toHaveClass("break-keep", "wrap-anywhere");
  });

  it("세 칸을 채워 저장하면 환불계좌를 보내고 저장 완료를 알린다", async () => {
    const onSaved = vi.fn();
    renderModal({ onSaved });
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
    fillAccount();

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "mypage/refund-account",
      expect.objectContaining({
        json: {
          refund_request_id: 7,
          refund_bank: "20",
          refund_account: "110123456789",
          refund_holder: "김학부모",
        },
      }),
    );
  });

  it("학생이 결제한 주문이면 학생 명의 계좌가 없다는 선택을 보이고 켜면 함께 보낸다", async () => {
    renderModal({ studentPaid: true });
    fireEvent.click(screen.getByLabelText("학생 명의 계좌가 없어요"));
    fillAccount();

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(mocks.post).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "mypage/refund-account",
      expect.objectContaining({
        json: expect.objectContaining({ account_parent_named: true }),
      }),
    );
  });

  it("저장이 거절되면 코드에 맞는 안내를 보이고 저장 완료를 알리지 않는다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code: "WC134", detail: "x" }),
    );
    const onSaved = vi.fn();
    renderModal({ onSaved });
    fillAccount();

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(
      await screen.findByText(
        "이미 처리됐거나 계좌를 넣을 수 없는 신청입니다.",
      ),
    ).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("학부모가 결제한 주문에는 그 선택이 없다", () => {
    renderModal();

    expect(
      screen.queryByLabelText("학생 명의 계좌가 없어요"),
    ).not.toBeInTheDocument();
  });
});
