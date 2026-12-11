// 환불 신청 모달: 산정, 주문 항목, 신청을 /api/mypage/* 로 부른다.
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

import RefundRequestModal from "@/components/mypage/RefundRequestModal";
import { ApiError } from "@/lib/http/client";

const ORDER = { id: "order_1", order_name: "위닝 목표관리", amount: 1000 };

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

const problem = (code: string) =>
  new ApiError({ status: 409, code, detail: code });

const onSubmitted = vi.fn();
const onStaleData = vi.fn();

function renderModal() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RefundRequestModal
        open
        order={ORDER}
        onClose={() => {}}
        onSubmitted={onSubmitted}
        onStaleData={onStaleData}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  onSubmitted.mockReset();
  onStaleData.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/refund-quote") return QUOTE;
    if (path === "mypage/order-items")
      return { items: [{ id: 1, product_id: null }] };
    if (path === "mypage/bundle-items") return { items: [] };
    throw new Error(`unexpected ${path}`);
  });
});

async function submit() {
  fireEvent.click(await screen.findByLabelText("단순 변심"));
  const button = screen.getByRole("button", { name: "환불 하기" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

describe("RefundRequestModal 서버 경로", () => {
  it("주문명 제목은 잘리지 않고 줄바꿈된다", async () => {
    renderModal();

    const title = await screen.findByText("위닝 목표관리", { selector: "p" });
    expect(title).not.toHaveClass("truncate");
    expect(title).toHaveClass("break-keep", "wrap-anywhere");
  });

  it("구성서비스 선택 목록의 항목명은 잘리지 않고 줄바꿈된다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/refund-quote")
        return {
          ...QUOTE,
          lines: [
            { ...QUOTE.lines[0], item_name: "구성서비스 가" },
            {
              order_item_id: 2,
              item_name: "구성서비스 나",
              paid_allocated: 500,
              refund: 400,
            },
          ],
        };
      if (path === "mypage/order-items")
        return {
          items: [
            { id: 1, product_id: null },
            { id: 2, product_id: null },
          ],
        };
      if (path === "mypage/bundle-items") return { items: [] };
      throw new Error(`unexpected ${path}`);
    });
    renderModal();

    const name = await screen.findByText("구성서비스 나", { selector: "span" });
    expect(name).not.toHaveClass("truncate");
    expect(name).toHaveClass(
      "min-w-0",
      "flex-1",
      "break-keep",
      "wrap-anywhere",
    );
  });

  it("열면 주문 번호로 산정과 주문 항목을 읽고 환불 금액을 보여준다", async () => {
    renderModal();

    expect(await screen.findByText("최종 환불액")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/refund-quote",
      expect.objectContaining({ searchParams: { order_id: "order_1" } }),
    );
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/order-items",
      expect.objectContaining({ searchParams: { order_id: "order_1" } }),
    );
  });

  it("산정이 거부되면 code 에 맞는 문구를 보여준다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/refund-quote") throw problem("WC006");
      return { items: [] };
    });
    renderModal();

    expect(
      await screen.findByText("결제가 확인된 주문만 환불 신청할 수 있어요."),
    ).toBeInTheDocument();
  });

  it("사유를 고르고 신청하면 주문 번호와 사유를 보내고 끝나면 알린다", async () => {
    mocks.post.mockResolvedValue({
      id: 7,
      order_id: "order_1",
      status: "requested",
      approval_status: "approved",
    });
    renderModal();

    await submit();

    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith("mypage/refund-request", {
      json: { order_id: "order_1", reason: "단순 변심" },
    });
  });

  it("이미 신청이 있으면(WC007) 문구를 보여주고 목록을 다시 읽게 알린다", async () => {
    mocks.post.mockRejectedValue(problem("WC007"));
    renderModal();

    await submit();

    expect(
      await screen.findByText("이미 처리 중인 환불 신청이 있어요."),
    ).toBeInTheDocument();
    expect(onStaleData).toHaveBeenCalled();
    expect(onSubmitted).not.toHaveBeenCalled();
  });

  it("알 수 없는 오류는 기본 문구를 보여준다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderModal();

    await submit();

    expect(
      await screen.findByText(
        "환불 신청에 실패했어요. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("신청하는 동안 버튼을 막는다", async () => {
    mocks.post.mockReturnValue(new Promise(() => {}));
    renderModal();

    await submit();

    expect(
      await screen.findByRole("button", { name: "접수 중..." }),
    ).toBeDisabled();
  });
});
