import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  onChange: null as null | (() => void),
  removeChannel: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    // page_contents 변경 알림 구독. 알림이 오면 메뉴를 다시 읽는다.
    channel: () => {
      const channel = {
        on: (_event: string, _filter: unknown, callback: () => void) => {
          mocks.onChange = callback;
          return channel;
        },
        subscribe: () => channel,
      };
      return channel;
    },
    removeChannel: mocks.removeChannel,
  },
}));

import { useNavGroups } from "@/hooks/useNavGroups";
import { ApiError } from "@/lib/http/client";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const row = (over: Record<string, unknown>) => ({
  menu_group: "테스트그룹",
  menu_group_order: 1,
  menu_label: "회사소개",
  title: "회사소개",
  slug: "company-intro",
  sort_order: 1,
  is_active: true,
  ...over,
});

const respond = (items: unknown[]) =>
  mocks.get.mockReturnValue({
    json: async (schema: { parse: (v: unknown) => unknown }) =>
      schema.parse({ items }),
  });

beforeEach(() => {
  mocks.get.mockReset();
  mocks.onChange = null;
  mocks.removeChannel.mockReset();
  window.localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useNavGroups 서버 메뉴", () => {
  test("/api/site/page-contents 의 행으로 그룹을 만들고 캐시에 저장한다", async () => {
    respond([row({})]);
    const { result } = renderHook(() => useNavGroups(), { wrapper });
    await waitFor(() =>
      expect(result.current.some((group) => group.title === "테스트그룹")).toBe(
        true,
      ),
    );
    const group = result.current.find((g) => g.title === "테스트그룹");
    expect(group?.items).toEqual([
      { label: "회사소개", to: "/company-news", sortOrder: 1 },
    ]);
    expect(mocks.get).toHaveBeenCalledWith("site/page-contents", {
      signal: expect.any(AbortSignal),
    });
    expect(
      Object.values(window.localStorage).some((v) => v.includes("테스트그룹")),
    ).toBe(true);
  });

  test("조회가 실패하면 기본 메뉴를 그대로 두고 오류를 기록한다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 500, code: "x", detail: "boom" });
      },
    });
    const { result } = renderHook(() => useNavGroups(), { wrapper });
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(result.current.length).toBeGreaterThan(0);
    expect(result.current.some((g) => g.title === "테스트그룹")).toBe(false);
  });

  test("활성 행이 하나도 없으면 기본 메뉴를 그대로 둔다", async () => {
    respond([]);
    const { result } = renderHook(() => useNavGroups(), { wrapper });
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(result.current.length).toBeGreaterThan(0);
    expect(result.current.some((g) => g.title === "테스트그룹")).toBe(false);
  });

  test("page_contents 변경 알림이 오면 메뉴를 다시 읽고, 언마운트하면 구독을 푼다", async () => {
    respond([row({})]);
    const { unmount } = renderHook(() => useNavGroups(), { wrapper });
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1));
    mocks.onChange?.();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    unmount();
    expect(mocks.removeChannel).toHaveBeenCalled();
  });
});
