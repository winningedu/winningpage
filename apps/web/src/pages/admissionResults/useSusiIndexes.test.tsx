import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import {
  useSusiDepartments,
  useSusiUniversities,
  useTrendingDepartments,
} from "@/pages/admissionResults/useSusiIndexes";

function Wrapper({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const respond = (value: unknown) =>
  mocks.get.mockReturnValue({
    json: async (schema: { parse: (v: unknown) => unknown }) =>
      schema.parse(value),
  });

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useSusiUniversities", () => {
  test("읽는 동안은 loading 이고 끝나면 목록이다", async () => {
    respond({
      items: [
        { university_key: "a", university_name: "가대학", dept_count: 1 },
      ],
    });
    const { result } = renderHook(() => useSusiUniversities(false), {
      wrapper: Wrapper,
    });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.universities).toHaveLength(1);
    expect(result.current.error).toBe(false);
  });

  test("skip 이면 읽지 않는다", () => {
    renderHook(() => useSusiUniversities(true), { wrapper: Wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("실패하면 error 와 빈 목록이고 retry 로 다시 읽는다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    const { result } = renderHook(() => useSusiUniversities(false), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.universities).toEqual([]);

    respond({
      items: [
        { university_key: "a", university_name: "가대학", dept_count: 1 },
      ],
    });
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.error).toBe(false));
    await waitFor(() => expect(result.current.universities).toHaveLength(1));
  });
});

describe("useSusiDepartments", () => {
  test("대학 키가 비면 읽지 않고 loading 도 아니다", () => {
    const { result } = renderHook(() => useSusiDepartments("", false), {
      wrapper: Wrapper,
    });
    expect(mocks.get).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      departments: [],
      departmentsKey: "",
      loading: false,
      error: false,
    });
  });

  test("대학 키로 읽어 목록과 그 키를 돌려준다", async () => {
    respond({
      items: [
        { department_key: "d1", department_name: "가학과", tracks: null },
      ],
    });
    const { result } = renderHook(() => useSusiDepartments("u1", false), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.departmentsKey).toBe("u1");
    expect(result.current.departments).toEqual([
      { department_key: "d1", department_name: "가학과", tracks: [] },
    ]);
  });
});

describe("useTrendingDepartments", () => {
  test("실패해도 빈 목록이고 skip 이면 읽지 않는다", async () => {
    renderHook(() => useTrendingDepartments(true), { wrapper: Wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
    mocks.get.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    const { result } = renderHook(() => useTrendingDepartments(false), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(result.current.trending).toEqual([]);
  });
});
