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

import { useHomeSectionCopy } from "@/components/landing/useHomeSectionCopy";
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

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useHomeSectionCopy", () => {
  test("3행을 섹션 키별 제목 props로 매핑한다", async () => {
    respond({
      items: [
        {
          section_key: "acceptance",
          eyebrow: null,
          title_main: "큰A",
          title_sub: "중A",
        },
        {
          section_key: "services",
          eyebrow: "라벨",
          title_main: "큰S",
          title_sub: "중S",
        },
        {
          section_key: "mentor",
          eyebrow: "멘토라벨",
          title_main: "큰M",
          title_sub: null,
        },
      ],
    });
    const { result: hook } = renderHook(() => useHomeSectionCopy(), {
      wrapper,
    });
    await waitFor(() => expect(hook.current.acceptance).not.toBeNull());
    expect(hook.current.acceptance).toEqual({
      titleMain: "큰A",
      titleSub: "중A",
    });
    expect(hook.current.services).toEqual({
      eyebrow: "라벨",
      titleMain: "큰S",
      titleSub: "중S",
    });
    expect(hook.current.mentor).toEqual({
      eyebrow: "멘토라벨",
      titleMain: "큰M",
    });
    expect(mocks.get).toHaveBeenCalledWith("site/home-section-copy", {
      signal: expect.any(AbortSignal),
    });
  });

  test("행이 없거나 조회 실패면 null이고 오류를 기록한다", async () => {
    fail();
    const { result: hook } = renderHook(() => useHomeSectionCopy(), {
      wrapper,
    });
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(hook.current).toEqual({
      acceptance: null,
      services: null,
      mentor: null,
    });
  });
});
