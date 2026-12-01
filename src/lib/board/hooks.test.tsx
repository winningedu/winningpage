import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get, post: mocks.post },
}));

import { useBoardRows, useIncrementBoardView } from "./hooks";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.post.mockReturnValue({ json: async () => ({ view_count: 3 }) });
});

describe("useBoardRows", () => {
  test("게시판 종류를 source 로 보내고 signal 을 넘긴다", async () => {
    mocks.get.mockReturnValue({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse({ items: [{ id: "n1", title: "공지" }] }),
    });
    const { result } = renderHook(() => useBoardRows("notices"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.items).toHaveLength(1);
    expect(mocks.get).toHaveBeenCalledWith("board/rows", {
      searchParams: { source: "notices" },
      signal: expect.any(AbortSignal),
    });
  });

  test("enabled 가 거짓이면 읽지 않는다", () => {
    renderHook(() => useBoardRows("notices", { enabled: false }), { wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

describe("useIncrementBoardView", () => {
  test("서버 라우트에 테이블과 id 를 보낸다(시간대는 api 클라이언트 헤더가 싣는다)", async () => {
    const { result } = renderHook(() => useIncrementBoardView(), { wrapper });
    act(() => result.current.mutate({ table: "notices", id: 7 }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.post).toHaveBeenCalledWith("board/view", {
      json: { source: "notices", id: "7" },
    });
  });

  test("실패해도 던지지 않고 경고만 남긴다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.post.mockReturnValue({
      json: async () => {
        throw new Error("network");
      },
    });
    const { result } = renderHook(() => useIncrementBoardView(), { wrapper });
    act(() => result.current.mutate({ table: "notices", id: "abc" }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(warn).toHaveBeenCalledWith(
      "조회수 증가 실패(무시):",
      expect.any(Error),
    );
  });

  test("id 가 비면 요청하지 않는다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => useIncrementBoardView(), { wrapper });
    act(() => result.current.mutate({ table: "notices", id: null }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
