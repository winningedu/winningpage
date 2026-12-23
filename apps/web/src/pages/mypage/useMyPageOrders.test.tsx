// 결제 내역 훅: /api/mypage/orders 한 번으로 주문과 환불 신청을 읽는다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", () => ({
  // api.get(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));

import { useMyPageOrders } from "@/pages/mypage/useMyPageOrders";

const USER = { id: "u1", email: "a@example.com" };

const ORDER = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  created_at: "2026-11-01T00:00:00Z",
  paid_at: "2026-11-02T00:00:00Z",
  status: "paid",
  approval_status: "approved",
  approval_method: "parent_pays",
  reject_reason: null,
  method: "카드",
  vat: "91",
  card: null,
  virtual_account: null,
  easy_pay: null,
  cash_receipt: null,
  approved_at: "2026-11-02T00:00:00Z",
  order_items: [],
  list_amount: 1000,
  discount_amount: 0,
  coupon_redemptions: [],
  payer_notice_state: null,
  status_word: "결제 완료",
  refunded_amount: 0,
  max_refund_amount: 1000,
};

const REFUND = {
  id: 7,
  order_id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 900,
  gross_amount: 1000,
  reason: null,
  status: "requested",
  approval_status: "requested",
  student_profile_id: "s1",
  created_at: "2026-11-03T00:00:00Z",
  quote: [],
  order_item_ids: null,
  terms_version: "v10",
  account_parent_named: false,
  created_by_system: false,
  needs_refund_account: false,
  account_rejected: false,
  can_reapply: false,
};

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mocks.get.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe("useMyPageOrders", () => {
  it("주문과 환불 신청을 서버 경로 하나로 읽는다", async () => {
    mocks.get.mockResolvedValue({ orders: [ORDER], refunds: [REFUND] });
    const { result } = renderHook(() => useMyPageOrders(USER), { wrapper });

    await waitFor(() => expect(result.current.orders).toHaveLength(1));
    expect(result.current.refunds).toHaveLength(1);
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/orders",
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it("사용자가 없으면 부르지 않고 빈 목록이다", () => {
    const { result } = renderHook(() => useMyPageOrders(null), { wrapper });

    expect(result.current.orders).toEqual([]);
    expect(result.current.refunds).toEqual([]);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("읽기에 실패하면 빈 목록이다", async () => {
    mocks.get.mockImplementation(async () => {
      throw new Error("boom");
    });
    const { result } = renderHook(() => useMyPageOrders(USER), { wrapper });

    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(result.current.orders).toEqual([]);
    expect(result.current.refunds).toEqual([]);
  });

  it("응답이 계약과 맞지 않으면 빈 목록이 아니라 읽기 실패로 알린다", async () => {
    mocks.get.mockResolvedValue({ orders: [{ id: 1 }], refunds: [] });
    const { result } = renderHook(() => useMyPageOrders(USER), { wrapper });

    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.orders).toEqual([]);
  });

  it("읽기에 성공하면 읽기 실패가 아니다", async () => {
    mocks.get.mockResolvedValue({ orders: [ORDER], refunds: [] });
    const { result } = renderHook(() => useMyPageOrders(USER), { wrapper });

    await waitFor(() => expect(result.current.orders).toHaveLength(1));
    expect(result.current.loadError).toBe(false);
  });

  it("reload 는 두 목록을 함께 다시 읽는다", async () => {
    mocks.get.mockResolvedValue({ orders: [ORDER], refunds: [] });
    const { result } = renderHook(() => useMyPageOrders(USER), { wrapper });
    await waitFor(() => expect(result.current.orders).toHaveLength(1));

    mocks.get.mockResolvedValue({ orders: [ORDER], refunds: [REFUND] });
    await result.current.reload();

    await waitFor(() => expect(result.current.refunds).toHaveLength(1));
  });
});
