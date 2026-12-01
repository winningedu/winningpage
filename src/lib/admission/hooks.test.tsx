import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import { ApiError } from "@/lib/http/client";
import { useAdmissionActiveYear, useAppSettingBool } from "./hooks";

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
    const { result } = renderHook(() => useAdmissionActiveYear(), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(2028));
    expect(mocks.get).toHaveBeenCalledWith("admission/active-year", {
      signal: expect.any(AbortSignal),
    });
  });

  test("설정이 없어(404) 읽지 못하면 data 가 비어 있다", async () => {
    fail(new ApiError({ status: 404, code: "NOT_FOUND", detail: "x" }));
    const { result } = renderHook(() => useAdmissionActiveYear(), { wrapper });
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
      wrapper,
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
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });
});
