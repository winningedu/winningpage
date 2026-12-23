// 학부모 환불 확인 모달: 주문 항목과 승인, 반려 응답을 /api/mypage/* 로 부른다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // api.get(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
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
import { ApiError } from "@/lib/http/client";

const REQUEST = {
  id: 7,
  order_id: "order_1",
  order_name: "위닝 목표관리",
  amount: 900,
  gross_amount: 1000,
  reason: "단순 변심",
};

const onResponded = vi.fn();

function renderModal(virtualAccount: { bank?: string } | null = null) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundApprovalModal
        open
        request={REQUEST}
        virtualAccount={virtualAccount}
        childName="김자녀"
        onClose={() => {}}
        onResponded={onResponded}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  onResponded.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/order-items")
      return { items: [{ id: 1, product_id: null }] };
    if (path === "mypage/bundle-items") return { items: [] };
    throw new Error(`unexpected ${path}`);
  });
});

describe("RefundApprovalModal 서버 경로", () => {
  it("주문명 제목은 잘리지 않고 줄바꿈된다", async () => {
    renderModal();

    const title = await screen.findByText("위닝 목표관리", { selector: "p" });
    expect(title).not.toHaveClass("truncate");
    expect(title).toHaveClass("break-keep", "wrap-anywhere");
  });

  it("열면 주문 번호로 주문 항목을 읽는다", async () => {
    renderModal();

    await waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "mypage/order-items",
        expect.objectContaining({ searchParams: { order_id: "order_1" } }),
      ),
    );
  });

  it("승인하면 신청 번호와 승인 여부만 보내고 끝나면 알린다", async () => {
    mocks.post.mockResolvedValue({
      id: 7,
      status: "requested",
      approval_status: "approved",
    });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "환불 승인" }));

    await waitFor(() => expect(onResponded).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith("mypage/refund-response", {
      json: { refund_request_id: 7, approve: true },
    });
  });

  it("반려는 사유를 함께 보낸다", async () => {
    mocks.post.mockResolvedValue({
      id: 7,
      status: "requested",
      approval_status: "rejected",
    });
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "반려" }));
    fireEvent.change(
      screen.getByPlaceholderText("반려 사유를 입력해 주세요."),
      {
        target: { value: "잘못 신청함" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "반려하기" }));

    await waitFor(() => expect(onResponded).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith("mypage/refund-response", {
      json: {
        refund_request_id: 7,
        approve: false,
        reject_reason: "잘못 신청함",
      },
    });
  });

  it("이미 응답한 신청(WC028)이면 code 에 맞는 문구를 보여준다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code: "WC028", detail: "WC028" }),
    );
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "환불 승인" }));

    expect(
      await screen.findByText("이미 응답한 환불 요청이에요."),
    ).toBeInTheDocument();
    expect(onResponded).not.toHaveBeenCalled();
  });

  it("알 수 없는 오류는 기본 문구를 보여준다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "환불 승인" }));

    expect(
      await screen.findByText("처리에 실패했어요. 잠시 후 다시 시도해 주세요."),
    ).toBeInTheDocument();
  });

  it("응답하는 동안 버튼을 막는다", async () => {
    mocks.post.mockReturnValue(new Promise(() => {}));
    renderModal();

    fireEvent.click(await screen.findByRole("button", { name: "환불 승인" }));

    expect(
      await screen.findByRole("button", { name: "처리 중..." }),
    ).toBeDisabled();
  });
});
