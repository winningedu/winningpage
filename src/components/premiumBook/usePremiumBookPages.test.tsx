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

import { usePremiumBookPages } from "@/components/premiumBook/usePremiumBookPages";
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

const fail = () =>
  mocks.get.mockReturnValue({
    json: async () => {
      throw new ApiError({ status: 500, code: "x", detail: "boom" });
    },
  });

const page = (id: number) => ({
  id,
  sort_order: id,
  image_url: `/book/${id}.png`,
});

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("usePremiumBookPages", () => {
  test("/api/site/premium-book-pages 로 읽은 페이지를 돌려준다", async () => {
    respond({ items: [page(1), page(2)] });
    const { result } = renderHook(() => usePremiumBookPages(), { wrapper });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.pages.map((p) => p.sort_order)).toEqual([1, 2]);
    expect(result.current.error).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith("site/premium-book-pages", {
      signal: expect.any(AbortSignal),
    });
  });

  test("조회가 실패하면 error 를 돌려주고 페이지는 비운다", async () => {
    fail();
    const { result } = renderHook(() => usePremiumBookPages(), { wrapper });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.pages).toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });

  test("retry 는 다시 읽고 오류를 지운다", async () => {
    fail();
    const { result } = renderHook(() => usePremiumBookPages(), { wrapper });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    respond({ items: [page(1)] });
    result.current.retry();
    await waitFor(() => expect(result.current.error).toBeNull());
    await waitFor(() => expect(result.current.pages).toHaveLength(1));
  });

  test("개발 모드에서 DB 가 비어 있고 오류가 없으면 더미 16장으로 대체한다", async () => {
    respond({ items: [] });
    const { result } = renderHook(() => usePremiumBookPages(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.pages).toHaveLength(16);
  });
});
