import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { useParentChild } from "@/components/growth/parent/useParentChild";
import { ApiError } from "@/lib/http/client";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const respond = (value: unknown) =>
  mocks.get.mockReturnValue({
    json: async (schema: { parse: (v: unknown) => unknown }) =>
      schema.parse(value),
  });

beforeEach(() => {
  mocks.get.mockReset();
});

describe("useParentChild", () => {
  test("서버가 연결을 확인하면 이름과 함께 linked 로 바뀐다", async () => {
    respond({ childName: "김하늘" });
    const { result } = renderHook(() => useParentChild("child-1"), { wrapper });
    expect(result.current).toEqual({ status: "loading" });
    await waitFor(() =>
      expect(result.current).toEqual({
        status: "linked",
        childName: "김하늘",
      }),
    );
    expect(mocks.get).toHaveBeenCalledWith("growth/parent-child", {
      searchParams: { childId: "child-1" },
      signal: expect.any(AbortSignal),
    });
  });

  test("연결된 자녀가 아니라는 403 은 not-linked 다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 403,
          code: "NOT_LINKED",
          detail: "연결된 자녀가 아니에요.",
        });
      },
    });
    const { result } = renderHook(() => useParentChild("child-1"), { wrapper });
    await waitFor(() =>
      expect(result.current).toEqual({ status: "not-linked" }),
    );
  });

  test("조회가 실패해도 not-linked 다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: null, code: "NETWORK", detail: "x" });
      },
    });
    const { result } = renderHook(() => useParentChild("child-1"), { wrapper });
    await waitFor(() =>
      expect(result.current).toEqual({ status: "not-linked" }),
    );
  });

  test("자녀 id 가 없으면 묻지 않고 not-linked 다", () => {
    const { result } = renderHook(() => useParentChild(undefined), { wrapper });
    expect(result.current).toEqual({ status: "not-linked" });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
