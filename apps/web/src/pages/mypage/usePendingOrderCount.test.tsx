// 결제 대기 주문 건수 훅: /api/mypage/pending-order-count 를 읽는다. 학부모만 읽고, 실패하면 0 이다.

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

import { usePendingOrderCount } from "@/pages/mypage/usePendingOrderCount";

const USER = { id: "parent-1", email: "p@example.com" };

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

let client: QueryClient;

beforeEach(() => {
  mocks.get.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe("usePendingOrderCount", () => {
  it("학부모면 서버가 센 건수를 돌려준다", async () => {
    mocks.get.mockResolvedValue({ count: 2 });
    const { result } = renderHook(() => usePendingOrderCount(USER, true), {
      wrapper,
    });

    await waitFor(() => expect(result.current.pendingOrderCount).toBe(2));
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/pending-order-count",
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it("학부모가 아니면 부르지 않고 0 이다", async () => {
    const { result } = renderHook(() => usePendingOrderCount(USER, false), {
      wrapper,
    });

    expect(result.current.pendingOrderCount).toBe(0);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("읽기에 실패하면 0 이다", async () => {
    mocks.get.mockImplementation(async () => {
      throw new Error("boom");
    });
    const { result } = renderHook(() => usePendingOrderCount(USER, true), {
      wrapper,
    });

    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(result.current.pendingOrderCount).toBe(0);
  });

  it("reload 는 다시 읽어 건수를 맞춘다", async () => {
    mocks.get.mockResolvedValue({ count: 2 });
    const { result } = renderHook(() => usePendingOrderCount(USER, true), {
      wrapper,
    });
    await waitFor(() => expect(result.current.pendingOrderCount).toBe(2));

    mocks.get.mockResolvedValue({ count: 1 });
    await result.current.reload();

    await waitFor(() => expect(result.current.pendingOrderCount).toBe(1));
  });
});
