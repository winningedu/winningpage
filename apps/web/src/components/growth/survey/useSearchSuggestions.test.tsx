import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchDepartments: vi.fn(),
  searchUniversities: vi.fn(),
}));

vi.mock("@/components/growth/survey/surveySearch", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/components/growth/survey/surveySearch")
  >()),
  searchDepartments: mocks.searchDepartments,
  searchUniversities: mocks.searchUniversities,
}));

import { useSearchSuggestions } from "@/components/growth/survey/useSearchSuggestions";

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mocks.searchDepartments.mockReset();
  mocks.searchUniversities.mockReset();
});

describe("useSearchSuggestions", () => {
  test("검색어가 비면 묻지 않고 idle 이다", () => {
    const { result } = renderHook(
      () => useSearchSuggestions("  ", "department"),
      {
        wrapper,
      },
    );
    expect(result.current).toEqual({ results: [], outcome: "idle" });
    expect(mocks.searchDepartments).not.toHaveBeenCalled();
  });

  test("입력이 멈춘 뒤에 한 번 묻고 결과를 돌려준다", async () => {
    mocks.searchDepartments.mockResolvedValue(["경영학과", "경영학부"]);
    const { result } = renderHook(
      () => useSearchSuggestions("경영", "department"),
      { wrapper },
    );
    expect(result.current.outcome).toBe("loading");
    expect(mocks.searchDepartments).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.outcome).toBe("results"));
    expect(result.current.results).toEqual(["경영학과", "경영학부"]);
    expect(mocks.searchDepartments).toHaveBeenCalledTimes(1);
    expect(mocks.searchDepartments).toHaveBeenCalledWith(
      "경영",
      expect.any(AbortSignal),
    );
  });

  test("대학은 대학 검색을 쓴다", async () => {
    mocks.searchUniversities.mockResolvedValue(["고려대"]);
    const { result } = renderHook(
      () => useSearchSuggestions("고려", "university"),
      { wrapper },
    );
    await waitFor(() => expect(result.current.results).toEqual(["고려대"]));
    expect(mocks.searchDepartments).not.toHaveBeenCalled();
  });

  test("빠르게 고쳐 쓰면 마지막 검색어만 묻는다", async () => {
    mocks.searchDepartments.mockResolvedValue(["경영학과"]);
    const { result, rerender } = renderHook(
      ({ query }) => useSearchSuggestions(query, "department"),
      { wrapper, initialProps: { query: "경" } },
    );
    act(() => rerender({ query: "경영" }));
    await waitFor(() => expect(result.current.outcome).toBe("results"));
    expect(mocks.searchDepartments).toHaveBeenCalledTimes(1);
    expect(mocks.searchDepartments.mock.calls[0]?.[0]).toBe("경영");
  });

  test("결과가 없거나 조회가 실패하면 직접 입력 분기(empty)다", async () => {
    mocks.searchDepartments.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(
      () => useSearchSuggestions("없는학과", "department"),
      { wrapper },
    );
    await waitFor(() => expect(result.current.outcome).toBe("empty"));
    expect(result.current.results).toEqual([]);
  });
});
