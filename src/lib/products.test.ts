// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { rows, get } = vi.hoisted(() => ({
  rows: { current: [] as Record<string, unknown>[] },
  get: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => {
      get(...args);
      return { json: async () => ({ items: rows.current }) };
    },
  },
}));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { useProducts } from "@/lib/products";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

function row(id: string, isOrderable: boolean | null | undefined) {
  return {
    id,
    service_key: "mentor",
    service_name: "위닝 콜멘토",
    name: `상품 ${id}`,
    ...(isOrderable === undefined ? {} : { is_orderable: isOrderable }),
  };
}

describe("useProducts isOrderable 매핑", () => {
  it("is_orderable 값을 상품의 isOrderable 로 싣는다", async () => {
    rows.current = [row("a", true), row("b", false)];
    const { result } = renderHook(() => useProducts(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const products = result.current.services[0]?.products ?? [];
    expect(products.map((p) => p.isOrderable)).toEqual([true, false]);
  });

  it("값이 없거나 null 이면 주문 불가로 본다", async () => {
    rows.current = [row("a", null), row("b", undefined)];
    const { result } = renderHook(() => useProducts(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const products = result.current.services[0]?.products ?? [];
    expect(products.map((p) => p.isOrderable)).toEqual([false, false]);
  });
});

describe("useProducts 추가 이용권 분리", () => {
  it("addon_only 행은 services 에서 빼고 addons 에 서비스 정보와 함께 싣는다", async () => {
    rows.current = [
      row("a", true),
      {
        id: "x",
        service_key: "suhaeng",
        service_name: "위닝 수행평가",
        name: "[추가 1회] 위닝 수행평가",
        price: 2000,
        list_price: 2000,
        is_orderable: true,
        addon_only: true,
      },
    ];
    const { result } = renderHook(() => useProducts(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.services.map((s) => s.key)).toEqual(["mentor"]);
    expect(result.current.addons).toHaveLength(1);
    expect(result.current.addons[0]).toMatchObject({
      id: "x",
      serviceKey: "suhaeng",
      serviceName: "위닝 수행평가",
      price: 2000,
    });
  });
});

describe("useProducts 요청", () => {
  it("serviceKey 를 넘기면 그 서비스만 /api/site/products 로 읽는다", async () => {
    get.mockClear();
    rows.current = [row("a", true)];
    const { result } = renderHook(() => useProducts("mentor"), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(get).toHaveBeenCalledWith("site/products", {
      searchParams: { serviceKey: "mentor" },
      signal: expect.any(AbortSignal),
    });
  });

  it("인자가 없으면 서비스 필터 없이 읽는다", async () => {
    get.mockClear();
    rows.current = [row("a", true)];
    const { result } = renderHook(() => useProducts(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(get).toHaveBeenCalledWith("site/products", {
      searchParams: {},
      signal: expect.any(AbortSignal),
    });
  });
});
