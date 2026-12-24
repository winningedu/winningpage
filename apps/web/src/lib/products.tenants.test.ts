// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  session: null as null | { user: { id: string } },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: mocks.session } }) },
  },
}));

import { ApiError } from "@/lib/http/client";
import { useMatchedTenantIds } from "@/lib/products";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

beforeEach(() => {
  mocks.get.mockReset();
  mocks.session = null;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("useMatchedTenantIds", () => {
  it("세션이 없으면 서버를 부르지 않고 빈 목록으로 확정한다", async () => {
    const { result } = renderHook(() => useMatchedTenantIds(), {
      wrapper: QueryTestProvider,
    });
    expect(result.current.loaded).toBe(false);
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.ids).toEqual([]);
    expect(result.current.isGeneralCustomer).toBe(true);
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("세션이 있으면 학생 프로필 id 를 넘겨 소속 기관 목록을 읽는다", async () => {
    mocks.session = { user: { id: "u1" } };
    mocks.get.mockReturnValue({
      json: async () => ({ ids: ["t1", "t2"], isGeneralCustomer: true }),
    });
    const { result } = renderHook(() => useMatchedTenantIds("sp-1"), {
      wrapper: QueryTestProvider,
    });
    expect(result.current.isGeneralCustomer).toBe(false);
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.ids).toEqual(["t1", "t2"]);
    expect(result.current.isGeneralCustomer).toBe(true);
    expect(mocks.get).toHaveBeenCalledWith("site/matched-tenant-ids", {
      searchParams: { studentProfileId: "sp-1" },
      signal: expect.any(AbortSignal),
    });
  });

  it("응답에 일반 고객 값이 없으면 거짓이다", async () => {
    mocks.session = { user: { id: "u1" } };
    mocks.get.mockReturnValue({ json: async () => ({ ids: [] }) });
    const { result } = renderHook(() => useMatchedTenantIds(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.isGeneralCustomer).toBe(false);
  });

  it("조회가 실패하면 빈 목록으로 확정하고 경고를 남긴다", async () => {
    mocks.session = { user: { id: "u1" } };
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 500, code: "x", detail: "boom" });
      },
    });
    const { result } = renderHook(() => useMatchedTenantIds(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.ids).toEqual([]);
    expect(result.current.isGeneralCustomer).toBe(false);
    expect(console.warn).toHaveBeenCalled();
  });
});
