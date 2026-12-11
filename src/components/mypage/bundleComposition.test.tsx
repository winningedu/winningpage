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

import { useBundleCompositionMap } from "@/components/mypage/bundleComposition";

const rows = [
  ["suhaeng", 1, 2],
  ["selfeval", 1, 2],
  ["target", 1, null],
  ["inquiry", 1, 2],
  ["growth", null, 1],
  ["diagnose", null, 1],
].map(([program_key, duration_months, session_quota]) => ({
  product_id: "p1",
  program_key,
  duration_months,
  session_quota,
  list_price: 1000,
}));

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mocks.get.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe("useBundleCompositionMap", () => {
  it("6개 구성을 라벨 한글화하고 학습진단부터 자기평가 순으로 보여준다", async () => {
    mocks.get.mockResolvedValue({ items: rows });
    const { result } = renderHook(() => useBundleCompositionMap(["p1"]), {
      wrapper,
    });
    await waitFor(() => expect(result.current.get("p1")).toBeDefined());
    expect(result.current.get("p1")).toEqual([
      "학습진단서비스 1회",
      "목표관리서비스 1개월",
      "성장설계서비스 1회",
      "수행평가서비스 2회권",
      "심화탐구서비스 2회권",
      "자기평가서비스 2회권",
    ]);
  });

  it("중복을 걷고 정렬한 상품 번호를 쉼표로 이어 한 번에 묻는다", async () => {
    mocks.get.mockResolvedValue({ items: [] });
    renderHook(() => useBundleCompositionMap(["p2", null, "p1", "p2"]), {
      wrapper,
    });
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1));
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/bundle-items",
      expect.objectContaining({ searchParams: { product_ids: "p1,p2" } }),
    );
  });

  it("주문 번호가 있으면 함께 보내 산 때의 구성을 받는다", async () => {
    mocks.get.mockResolvedValue({ items: [] });
    renderHook(() => useBundleCompositionMap(["p1"], "o1"), { wrapper });
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1));
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/bundle-items",
      expect.objectContaining({
        searchParams: { product_ids: "p1", order_id: "o1" },
      }),
    );
  });

  it("상품 번호가 없으면 묻지 않고 빈 맵이다", () => {
    const { result } = renderHook(() => useBundleCompositionMap([]), {
      wrapper,
    });
    expect(result.current.size).toBe(0);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("읽기에 실패하면 구성 줄만 생략하고 빈 맵이다", async () => {
    mocks.get.mockImplementation(async () => {
      throw new Error("boom");
    });
    const { result } = renderHook(() => useBundleCompositionMap(["p1"]), {
      wrapper,
    });
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(result.current.size).toBe(0);
  });
});
