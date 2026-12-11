import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () =>
    (await import("@/pages/admin/knowledge/evals/fakeApi")).clientMock,
);

import { ApiError } from "@/lib/http/client";
import { on, resetApi } from "@/pages/admin/knowledge/evals/fakeApi";
import useResourceTitles from "@/pages/admin/knowledge/evals/useResourceTitles";

const R1 = "3f1c2d4e-0000-4000-8000-000000000001";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  resetApi();
});

describe("useResourceTitles", () => {
  test("불러오기 전에는 loading, 불러오면 ready 와 제목을 돌려준다", async () => {
    on("GET", "admin/knowledge-items/titles", {
      items: [{ id: R1, title: "자료 1" }],
    });
    const { result } = renderHook(() => useResourceTitles([R1]), { wrapper });
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.titles).toEqual({ [R1]: "자료 1" });
  });

  test("조회가 실패하면 error 로 알린다", async () => {
    on("GET", "admin/knowledge-items/titles", () => {
      throw new ApiError({ status: 500, code: "INTERNAL", detail: "x" });
    });
    const { result } = renderHook(() => useResourceTitles([R1]), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("error"));
  });
});
