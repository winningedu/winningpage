import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";
import { useEnrollmentOrder } from "@/pages/checkout/useEnrollmentOrder";

const ORDER = {
  id: "o1",
  status: "pending",
  approval_status: "requested",
  approval_method: "parent_pays",
  order_name: "테스트 주문",
  list_amount: 10000,
  discount_amount: 1000,
  amount: 9000,
  student_profile_id: "s1",
  requested_at: "2026-12-11T01:00:00Z",
  responded_at: null as string | null,
};
const ITEM = {
  id: 7,
  name: "상품",
  list_price: 10000,
  price: 9000,
  quantity: 1,
  product_id: "p1",
  service_key: "goal",
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {children}
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("useEnrollmentOrder", () => {
  it("주문 id 로 결제 요청을 읽고 읽는 동안은 loading 이다", async () => {
    mocks.get.mockResolvedValue({
      order: ORDER,
      items: [ITEM],
      coupon_discount_amount: 0,
    });

    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });

    expect(result.current.orderLoading).toBe(true);
    await waitFor(() => expect(result.current.orderLoading).toBe(false));
    expect(mocks.get).toHaveBeenCalledWith(
      "checkout/order",
      expect.objectContaining({ searchParams: { orderId: "o1" } }),
    );
    expect(result.current.order).toEqual(ORDER);
    expect(result.current.orderItems).toEqual([ITEM]);
    expect(result.current.orderError).toBeNull();
    expect(result.current.isResume).toBe(false);
    expect(result.current.approvedOrder).toBeNull();
  });

  it("수락이 끝난 주문은 재개 모드이고 확정 금액으로 approvedOrder 를 미리 채운다", async () => {
    mocks.get.mockResolvedValue({
      order: { ...ORDER, approval_status: "approved" },
      items: [ITEM],
      coupon_discount_amount: 0,
    });

    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });

    await waitFor(() => expect(result.current.orderLoading).toBe(false));
    expect(result.current.isResume).toBe(true);
    expect(result.current.approvedOrder).toEqual({
      order_id: "o1",
      amount: 9000,
    });
  });

  it("수락 시각이 요청 시각과 같으면 학생 요청이 아니다", async () => {
    mocks.get.mockResolvedValue({
      order: {
        ...ORDER,
        approval_status: "approved",
        responded_at: ORDER.requested_at,
      },
      items: [ITEM],
      coupon_discount_amount: 0,
    });

    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });

    await waitFor(() => expect(result.current.orderLoading).toBe(false));
    expect(result.current.isResume).toBe(true);
    expect(result.current.fromStudentRequest).toBe(false);
  });

  it("학생 요청을 따로 수락한 주문은 학생 요청이다", async () => {
    mocks.get.mockResolvedValue({
      order: {
        ...ORDER,
        approval_status: "approved",
        responded_at: "2026-12-11T02:00:00Z",
      },
      items: [ITEM],
      coupon_discount_amount: 0,
    });

    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });

    await waitFor(() => expect(result.current.orderLoading).toBe(false));
    expect(result.current.fromStudentRequest).toBe(true);
  });

  it("결제 전이 아니거나 요청, 수락 상태가 아니면 not_actionable 이고 주문은 남긴다", async () => {
    mocks.get.mockResolvedValue({
      order: { ...ORDER, status: "paid" },
      items: [ITEM],
      coupon_discount_amount: 0,
    });

    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });

    await waitFor(() => expect(result.current.orderLoading).toBe(false));
    expect(result.current.orderError).toBe("not_actionable");
    expect(result.current.order?.status).toBe("paid");
    expect(result.current.orderItems).toEqual([]);
    expect(result.current.approvedOrder).toBeNull();
  });

  it("학부모가 동의만 한 주문은 학생만 결제하므로 not_actionable 이다", async () => {
    mocks.get.mockResolvedValue({
      order: {
        ...ORDER,
        approval_status: "approved",
        approval_method: "consent_only",
      },
      items: [ITEM],
      coupon_discount_amount: 0,
    });

    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });

    await waitFor(() => expect(result.current.orderLoading).toBe(false));
    expect(result.current.orderError).toBe("not_actionable");
    expect(result.current.approvedOrder).toBeNull();
  });

  it("읽기가 실패하면 not_found 이고 주문은 없다", async () => {
    mocks.get.mockRejectedValue(
      new ApiError({ status: 404, code: "ORDER_NOT_FOUND", detail: "x" }),
    );

    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });

    await waitFor(() => expect(result.current.orderLoading).toBe(false));
    expect(result.current.orderError).toBe("not_found");
    expect(result.current.order).toBeNull();
  });

  it("setApprovedOrder 로 수락 결과를 캐시한다", async () => {
    mocks.get.mockResolvedValue({
      order: ORDER,
      items: [ITEM],
      coupon_discount_amount: 0,
    });
    const { result } = renderHook(() => useEnrollmentOrder("o1"), { wrapper });
    await waitFor(() => expect(result.current.orderLoading).toBe(false));

    result.current.setApprovedOrder({ order_id: "o1", amount: 8000 });

    await waitFor(() =>
      expect(result.current.approvedOrder).toEqual({
        order_id: "o1",
        amount: 8000,
      }),
    );
  });
});
