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

import { useTermsDoc, useTermsDocs } from "@/hooks/useTermsDocs";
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

const term = (code: string, content: string | null = "본문") => ({
  code,
  title: `제목 ${code}`,
  content,
  effective_from: "2026-09-01",
  route: null,
});

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("useTermsDocs", () => {
  test("요청한 code 를 쉼표로 이어 /api/site/terms 로 읽고 code 별 문서로 돌려준다", async () => {
    respond({ items: [term("a"), term("b")] });
    const { result } = renderHook(() => useTermsDocs(["a", "b"]), { wrapper });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.docs?.a).toEqual({
      code: "a",
      title: "제목 a",
      content: "본문",
      effectiveFrom: "2026-09-01",
      route: null,
    });
    expect(mocks.get).toHaveBeenCalledWith("site/terms", {
      searchParams: { codes: "a,b" },
      signal: expect.any(AbortSignal),
    });
  });

  test("요청한 code 가 하나라도 없거나 본문이 비면 전체를 실패로 본다", async () => {
    respond({ items: [term("a"), term("b", null)] });
    const { result } = renderHook(() => useTermsDocs(["a", "b"]), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.docs).toBeNull();
    expect(result.current.error).toBe(
      "문서를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
    );
    expect(console.warn).toHaveBeenCalled();
  });

  test("조회가 실패하면 같은 오류 문구를 돌려준다", async () => {
    fail();
    const { result } = renderHook(() => useTermsDoc("a"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.doc).toBeNull();
    expect(result.current.error).toBe(
      "문서를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
    );
  });
});
