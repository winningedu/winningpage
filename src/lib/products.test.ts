// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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

import { filterOrgProducts, useProducts } from "@/lib/products";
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

// PRD-04#7.4: 소속을 지정한 패키지는 마감 일자가 지나면 이용신청 페이지에서도 내린다.
describe("filterOrgProducts 노출 마감 일자", () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  async function visibleIds(timeZone: string) {
    process.env.TZ = timeZone;
    rows.current = [
      { ...row("past", true), tenant_id: "t1", display_ends_on: "2026-12-09" },
      { ...row("next", true), tenant_id: "t1", display_ends_on: "2026-12-13" },
      { ...row("none", true), tenant_id: "t1", display_ends_on: null },
      // 두 시간대에서 지났는지가 갈리는 날짜다.
      { ...row("edge", true), tenant_id: "t1", display_ends_on: "2026-12-11" },
    ];
    const { result } = renderHook(() => useProducts(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    // 2026-12-11 10:30 UTC. 키리티마티는 12월 12일, 파고파고는 12월 10일이라
    // edge 의 마감 일자 당일(정본 미정)에 걸리지 않는다.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T10:30:00Z"));
    return filterOrgProducts(result.current.services, ["t1"]).flatMap((s) =>
      s.products.map((p) => p.id),
    );
  }

  it("보는 사람 시간대의 오늘이 마감 일자를 지난 상품을 내린다", async () => {
    expect(await visibleIds("Pacific/Kiritimati")).toEqual(["next", "none"]);
  });

  it("마감 일자가 아직 지나지 않은 시간대에서는 보인다", async () => {
    expect(await visibleIds("Pacific/Pago_Pago")).toEqual([
      "next",
      "none",
      "edge",
    ]);
  });
});
