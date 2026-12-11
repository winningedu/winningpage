import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ b2b: true }));

vi.mock("@/config/site", () => ({
  site: {
    features: {
      get b2bMenu() {
        return state.b2b;
      },
    },
  },
}));

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { useHomeMentors } from "@/hooks/useHomeMentors";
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

const row = (id: string, consent: boolean) => ({
  id,
  mentor_name: "김형준",
  badge: "위닝 8기",
  title_lines: ["김형준 멘토"],
  photo_url: null,
  photo_layout: null,
  card_width: null,
  sort_order: 1,
  consent_confirmed: consent,
});

beforeEach(() => {
  state.b2b = true;
  mocks.get.mockReset();
  respond({ items: [row("a", true), row("b", false)] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useHomeMentors 동의 확인", () => {
  test("스쿨멘토는 동의를 확인한 카드만 돌려주고 동의 칸을 함께 요청한다", async () => {
    const { result } = renderHook(() => useHomeMentors(), { wrapper });
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.mentors.map((m) => m.id)).toEqual(["a"]);
    expect(mocks.get).toHaveBeenCalledWith("site/home-mentors", {
      searchParams: { consent: "1" },
      signal: expect.any(AbortSignal),
    });
  });

  test("위닝은 동의 칸을 읽지 않고 모든 활성 카드를 돌려준다", async () => {
    state.b2b = false;
    const { result } = renderHook(() => useHomeMentors(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.mentors.map((m) => m.id)).toEqual(["a", "b"]);
    expect(mocks.get).toHaveBeenCalledWith("site/home-mentors", {
      searchParams: {},
      signal: expect.any(AbortSignal),
    });
  });

  test("조회가 실패하면 error 상태이고 오류를 기록한다", async () => {
    fail();
    const { result } = renderHook(() => useHomeMentors(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.mentors).toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });

  test("enabled 가 거짓이면 서버를 부르지 않고 ready 로 둔다", () => {
    const { result } = renderHook(() => useHomeMentors({ enabled: false }), {
      wrapper,
    });
    expect(result.current).toEqual({ mentors: [], status: "ready" });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
