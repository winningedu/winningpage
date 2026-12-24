// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  session: null as null | { user: { id: string } },
  // AuthProvider 밖이면 null 이다.
  auth: null as null | { user: { id: string } | null; isReady: boolean },
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuthOptional: () => mocks.auth,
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
  mocks.auth = null;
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

  it("로그인 확인이 끝나기 전에는 조회하지 않고 확정하지 않는다", async () => {
    mocks.auth = { user: null, isReady: false };
    mocks.session = { user: { id: "u1" } };
    const { result } = renderHook(() => useMatchedTenantIds(), {
      wrapper: QueryTestProvider,
    });
    await act(async () => {});
    expect(mocks.get).not.toHaveBeenCalled();
    expect(result.current.loaded).toBe(false);
    expect(result.current.isGeneralCustomer).toBe(false);
  });

  it("방문자가 회원으로 바뀌면 다시 조회한다", async () => {
    mocks.auth = { user: null, isReady: true };
    const { result, rerender } = renderHook(() => useMatchedTenantIds(), {
      wrapper: QueryTestProvider,
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.isGeneralCustomer).toBe(true);

    mocks.auth = { user: { id: "u1" }, isReady: true };
    mocks.session = { user: { id: "u1" } };
    mocks.get.mockReturnValue({
      json: async () => ({ ids: ["t1"], isGeneralCustomer: false }),
    });
    rerender();
    await waitFor(() => expect(result.current.ids).toEqual(["t1"]));
    expect(result.current.isGeneralCustomer).toBe(false);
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
