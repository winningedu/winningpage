import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get, post: mocks.post },
}));

import {
  useAcceptanceRates,
  useAdmissionCase,
  useAdmissionCaseLogos,
  useAdmissionCases,
  useBoardRows,
  useColumn,
  useColumnCategories,
  useColumns,
  useIncrementBoardView,
  useSpecialHighschoolCases,
} from "@/lib/board/hooks";
import { ApiError } from "@/lib/http/client";

function Wrapper({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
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
    const { result } = renderHook(() => useBoardRows("notices"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.items).toHaveLength(1);
    expect(mocks.get).toHaveBeenCalledWith("board/rows", {
      searchParams: { source: "notices" },
      signal: expect.any(AbortSignal),
    });
  });

  test("enabled 가 거짓이면 읽지 않는다", () => {
    renderHook(() => useBoardRows("notices", { enabled: false }), {
      wrapper: Wrapper,
    });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

describe("useIncrementBoardView", () => {
  test("서버 라우트에 테이블과 id 를 보낸다(시간대는 api 클라이언트 헤더가 싣는다)", async () => {
    const { result } = renderHook(() => useIncrementBoardView(), {
      wrapper: Wrapper,
    });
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
    const { result } = renderHook(() => useIncrementBoardView(), {
      wrapper: Wrapper,
    });
    act(() => result.current.mutate({ table: "notices", id: "abc" }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(warn).toHaveBeenCalledWith(
      "조회수 증가 실패(무시):",
      expect.any(Error),
    );
  });

  test("id 가 비면 요청하지 않는다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => useIncrementBoardView(), {
      wrapper: Wrapper,
    });
    act(() => result.current.mutate({ table: "notices", id: null }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.post).not.toHaveBeenCalled();
  });
});

describe("칼럼 읽기", () => {
  const respond = (value: unknown) =>
    mocks.get.mockReturnValue({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse(value),
    });

  test("useColumns 는 활성 칼럼 전량을 signal 과 함께 읽는다", async () => {
    respond({ items: [{ id: "1", title: "A", category: null }] });
    const { result } = renderHook(() => useColumns(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.items).toHaveLength(1);
    expect(mocks.get).toHaveBeenCalledWith("board/columns", {
      signal: expect.any(AbortSignal),
    });
  });

  test("useColumnCategories 는 불러오는 동안 빈 배열, 이후 label 배열이다", async () => {
    respond({ items: ["A", "B"] });
    const { result } = renderHook(() => useColumnCategories(), {
      wrapper: Wrapper,
    });
    expect(result.current).toEqual([]);
    await waitFor(() => expect(result.current).toEqual(["A", "B"]));
    expect(mocks.get).toHaveBeenCalledWith("board/column-categories", {
      signal: expect.any(AbortSignal),
    });
  });

  test("useColumnCategories 는 조회가 실패하면 오류를 남기고 빈 배열이다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.get.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    const { result } = renderHook(() => useColumnCategories(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(result.current).toEqual([]);
  });

  test("useColumn 은 id 를 문자열 query 로 보내고 item 을 돌려준다", async () => {
    respond({ item: { id: "7", title: "T" } });
    const { result } = renderHook(() => useColumn(7), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ id: "7", title: "T" });
    expect(mocks.get).toHaveBeenCalledWith("board/column", {
      searchParams: { id: "7" },
      signal: expect.any(AbortSignal),
    });
  });

  test("useColumn 은 서버가 404 를 주면 null 이고 오류가 아니다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 404, code: "NOT_FOUND", detail: "x" });
      },
    });
    const { result } = renderHook(() => useColumn("zz"), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  test("useColumn 은 id 가 없으면 읽지 않는다", () => {
    const { result } = renderHook(() => useColumn(undefined), {
      wrapper: Wrapper,
    });
    expect(result.current.isLoading).toBe(false);
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

describe("합격사례 읽기", () => {
  const respond = (value: unknown) =>
    mocks.get.mockReturnValue({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse(value),
    });

  test("useAdmissionCases 는 category 가 있으면 query 로 보낸다", async () => {
    respond({ items: [] });
    const { result } = renderHook(() => useAdmissionCases("susi"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith("board/admission-cases", {
      searchParams: { category: "susi" },
      signal: expect.any(AbortSignal),
    });
  });

  test("useAdmissionCases 는 category 가 없으면 통합 목록을 읽는다", async () => {
    respond({ items: [] });
    const { result } = renderHook(() => useAdmissionCases(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith("board/admission-cases", {
      searchParams: {},
      signal: expect.any(AbortSignal),
    });
  });

  test("useAdmissionCase 는 404 이면 null 이고 id 가 비면 읽지 않는다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 404, code: "NOT_FOUND", detail: "x" });
      },
    });
    const { result } = renderHook(() => useAdmissionCase("5"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith("board/admission-case", {
      searchParams: { id: "5" },
      signal: expect.any(AbortSignal),
    });
    mocks.get.mockClear();
    renderHook(() => useAdmissionCase(undefined), { wrapper: Wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("useAcceptanceRates 는 scope 를 보내고 enabled 가 거짓이면 읽지 않는다", async () => {
    respond({ items: [{ year: 2026, rate: 80 }] });
    const { result } = renderHook(() => useAcceptanceRates("susi-jungsi"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith("board/acceptance-rates", {
      searchParams: { scope: "susi-jungsi" },
      signal: expect.any(AbortSignal),
    });
    mocks.get.mockClear();
    renderHook(() => useAcceptanceRates("x", { enabled: false }), {
      wrapper: Wrapper,
    });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("useAdmissionCaseLogos 는 signal 과 함께 읽는다", async () => {
    respond({ items: [] });
    const { result } = renderHook(() => useAdmissionCaseLogos(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith("board/admission-case-logos", {
      signal: expect.any(AbortSignal),
    });
  });

  test("useSpecialHighschoolCases 는 signal 과 함께 읽는다", async () => {
    respond({ items: [], total: 0, types: [] });
    const { result } = renderHook(() => useSpecialHighschoolCases(2, "외고"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith("board/special-highschool-cases", {
      searchParams: { page: 2, type: "외고" },
      signal: expect.any(AbortSignal),
    });
  });

  test("useSpecialHighschoolCases 는 새 쪽이 올 때까지 이전 쪽을 보여 준다", async () => {
    respond({ items: [{ id: 1 }], total: 11, types: [] });
    const { result, rerender } = renderHook(
      ({ page }) => useSpecialHighschoolCases(page),
      { wrapper: Wrapper, initialProps: { page: 1 } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    mocks.get.mockReturnValue({ json: () => new Promise(() => {}) });
    rerender({ page: 2 });
    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.data?.items).toEqual([{ id: 1 }]);
  });
});
