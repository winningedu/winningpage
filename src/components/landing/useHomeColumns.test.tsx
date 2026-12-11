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

import { useHomeColumns } from "@/components/landing/useHomeColumns";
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

const gallery = (over: Record<string, unknown>) => ({
  category: null,
  content: null,
  content_json: null,
  created_at: "2026-10-01T00:00:00Z",
  id: "a",
  image_url: null,
  image_urls: null,
  is_active: true,
  is_featured: false,
  link_url: null,
  published_at: null,
  sort_order: 0,
  title: "A",
  updated_at: null,
  video_duration_seconds: null,
  view_count: 0,
  ...over,
});

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useHomeColumns", () => {
  test("처음에는 loading이고 조회가 끝나면 교육청소식을 뺀 박스를 돌려준다", async () => {
    respond({
      items: [
        gallery({ id: "a", title: "A" }),
        gallery({
          id: "b",
          title: "B",
          category: "교육청소식",
          created_at: "2026-10-02T00:00:00Z",
        }),
      ],
    });
    const { result } = renderHook(() => useHomeColumns(), { wrapper });
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.boxes.map((b) => b.id)).toEqual(["a"]);
    expect(mocks.get).toHaveBeenCalledWith("board/columns", {
      signal: expect.any(AbortSignal),
    });
  });

  test("조회가 실패하면 error 상태이고 오류를 기록한다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 500, code: "x", detail: "boom" });
      },
    });
    const { result } = renderHook(() => useHomeColumns(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.boxes).toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });
});
