import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import {
  guidelineResourceQuery,
  useAdmissionActiveYear,
  useAppSettingBool,
  useGuidelineResourceIndex,
  useGuidelineUniversities,
  useResultDepartments,
  useResultRows,
  useResultTrending,
  useResultUniversities,
  useUniversityDepartments,
  useUniversitySearch,
} from "@/lib/admission/hooks";
import { ApiError } from "@/lib/http/client";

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

const fail = (error: Error) =>
  mocks.get.mockReturnValue({
    json: async () => {
      throw error;
    },
  });

beforeEach(() => mocks.get.mockReset());

describe("useAdmissionActiveYear", () => {
  test("공개 연도를 signal 과 함께 읽는다", async () => {
    respond({ year: 2028 });
    const { result } = renderHook(() => useAdmissionActiveYear(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.data).toBe(2028));
    expect(mocks.get).toHaveBeenCalledWith("admission/active-year", {
      signal: expect.any(AbortSignal),
    });
  });

  test("설정이 없어(404) 읽지 못하면 data 가 비어 있다", async () => {
    fail(new ApiError({ status: 404, code: "NOT_FOUND", detail: "x" }));
    const { result } = renderHook(() => useAdmissionActiveYear(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe("useAppSettingBool", () => {
  test.each([
    [true, true],
    [false, false],
    ["true", true],
    ["false", false],
    ["yes", null],
    [null, null],
  ])("값 %s 는 %s 로 읽는다", async (value, expected) => {
    respond({ value });
    const { result } = renderHook(() => useAppSettingBool("signup_enabled"), {
      wrapper: Wrapper,
    });
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(expected);
    expect(mocks.get).toHaveBeenCalledWith("admission/app-setting", {
      searchParams: { key: "signup_enabled" },
      signal: expect.any(AbortSignal),
    });
  });

  test("조회가 실패하면 조용히 null 이다", async () => {
    fail(new Error("boom"));
    const { result } = renderHook(() => useAppSettingBool("signup_enabled"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });
});

describe("입결 읽기", () => {
  test("대학 목록은 가나다순으로 돌려준다", async () => {
    respond({
      items: [
        { university_key: "b", university_name: "나대학", dept_count: 1 },
        { university_key: "a", university_name: "가대학", dept_count: 2 },
      ],
    });
    const { result } = renderHook(() => useResultUniversities(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.map((row) => row.university_name)).toEqual([
      "가대학",
      "나대학",
    ]);
    expect(mocks.get).toHaveBeenCalledWith("admission/result-universities", {
      signal: expect.any(AbortSignal),
    });
  });

  test("모집단위는 가나다순이고 tracks 의 null 은 빈 배열이다", async () => {
    respond({
      items: [
        { department_key: "2", department_name: "나학과", tracks: null },
        { department_key: "1", department_name: "가학과", tracks: ["교과"] },
      ],
    });
    const { result } = renderHook(() => useResultDepartments("u1"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([
      { department_key: "1", department_name: "가학과", tracks: ["교과"] },
      { department_key: "2", department_name: "나학과", tracks: [] },
    ]);
    expect(mocks.get).toHaveBeenCalledWith("admission/result-departments", {
      searchParams: { universityKey: "u1" },
      signal: expect.any(AbortSignal),
    });
  });

  test("대학 키가 비면 모집단위를 읽지 않는다", () => {
    renderHook(() => useResultDepartments(""), { wrapper: Wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("입결 행은 표 연도 축과 함께 읽고 키가 모자라면 읽지 않는다", async () => {
    respond({ items: [{ result_year: 2025 }] });
    const { result } = renderHook(() => useResultRows("u1", "d1"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([{ result_year: 2025 }]);
    expect(mocks.get).toHaveBeenCalledWith("admission/result-rows", {
      searchParams: {
        universityKey: "u1",
        departmentKey: "d1",
        years: expect.stringMatching(/^\d{4}(,\d{4})*$/),
      },
      signal: expect.any(AbortSignal),
    });
    mocks.get.mockClear();
    renderHook(() => useResultRows("u1", ""), { wrapper: Wrapper });
    renderHook(() => useResultRows(null, "d1"), { wrapper: Wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("뜨는 학과는 12건 limit 으로 읽는다", async () => {
    respond({ items: [] });
    const { result } = renderHook(() => useResultTrending(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith("admission/result-trending", {
      searchParams: { limit: 12 },
      signal: expect.any(AbortSignal),
    });
  });

  test("조회가 실패하면 한국어 라벨로 오류를 남긴다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fail(new Error("boom"));
    renderHook(() => useResultUniversities(), { wrapper: Wrapper });
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        "대학 목록 조회 실패:",
        expect.any(Error),
      ),
    );
  });
});

describe("모집요강 읽기", () => {
  test("자료 목록은 연도를 query 로 보낸다", async () => {
    respond({ items: [] });
    const { result } = renderHook(() => useGuidelineResourceIndex(2027), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.get).toHaveBeenCalledWith(
      "admission/guideline-resource-index",
      {
        searchParams: { year: 2027 },
        signal: expect.any(AbortSignal),
      },
    );
  });

  test("연도가 바뀌면 새로 읽는다", async () => {
    respond({ items: [] });
    const { result, rerender } = renderHook(
      ({ year }) => useGuidelineResourceIndex(year),
      { wrapper: Wrapper, initialProps: { year: 2027 } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender({ year: 2028 });
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(mocks.get).toHaveBeenLastCalledWith(
      "admission/guideline-resource-index",
      { searchParams: { year: 2028 }, signal: expect.any(AbortSignal) },
    );
  });

  test("대학 목록은 signal 과 함께 읽고 실패하면 오류를 남긴다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fail(new Error("boom"));
    renderHook(() => useGuidelineUniversities(), { wrapper: Wrapper });
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        "대학 목록 조회 실패:",
        expect.any(Error),
      ),
    );
    expect(mocks.get).toHaveBeenCalledWith("admission/guideline-universities", {
      signal: expect.any(AbortSignal),
    });
  });

  test("본문 한 건은 id 와 열 목록을 보낸다", async () => {
    respond({ item: { id: 5 } });
    const client = new QueryClient();
    const { item } = await client.fetchQuery(
      guidelineResourceQuery("5", "id,html"),
    );
    expect(item).toEqual({ id: 5 });
    expect(mocks.get).toHaveBeenCalledWith("admission/guideline-resource", {
      searchParams: { id: "5", columns: "id,html" },
      signal: expect.any(AbortSignal),
    });
  });
});

describe("목표 대학 검색", () => {
  test("검색어를 다듬어 보내고 대학별로 묶어 돌려준다", async () => {
    respond({
      items: [
        { university_name: "서울대학교", department_name: "경영학과" },
        { university_name: "서울대학교", department_name: "의예과" },
      ],
    });
    const { result } = renderHook(() => useUniversitySearch(" 서울 "), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([
      { name: "서울대학교", departments: ["경영학과", "의예과"] },
    ]);
    expect(mocks.get).toHaveBeenCalledWith("admission/university-search", {
      searchParams: { term: "서울" },
      signal: expect.any(AbortSignal),
    });
  });

  test("검색어가 비면 읽지 않는다", () => {
    renderHook(() => useUniversitySearch("  "), { wrapper: Wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("검색이 실패하면 오류를 남기고 data 가 비어 있다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fail(new Error("boom"));
    const { result } = renderHook(() => useUniversitySearch("서울"), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(result.current.data).toBeUndefined();
  });

  test("학과 목록은 대학명을 name 으로 보내고 이름이 비면 읽지 않는다", async () => {
    respond({ items: ["경영학과"] });
    const { result } = renderHook(
      () => useUniversityDepartments("서울대학교"),
      {
        wrapper: Wrapper,
      },
    );
    await waitFor(() => expect(result.current.data).toEqual(["경영학과"]));
    expect(mocks.get).toHaveBeenCalledWith("admission/university-departments", {
      searchParams: { name: "서울대학교" },
      signal: expect.any(AbortSignal),
    });
    mocks.get.mockClear();
    renderHook(() => useUniversityDepartments(""), { wrapper: Wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
