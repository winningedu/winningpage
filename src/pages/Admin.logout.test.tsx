import "@testing-library/jest-dom/vitest";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    userId: "u1" as string | null,
    sectionRequests: 0,
    listeners,
    setUserId(next: string | null) {
      state.userId = next;
      for (const listener of listeners) listener();
    },
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: { user: { id: "u1" } } } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

// 실제 AuthProvider 처럼 값이 바뀌면 소비자(레이아웃, 섹션)가 다시 그려지게 한다.
vi.mock("@/context/AuthProvider", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useAuth: () => ({
      userId: useSyncExternalStore(
        (onChange) => {
          state.listeners.add(onChange);
          return () => state.listeners.delete(onChange);
        },
        () => state.userId,
      ),
    }),
  };
});

vi.mock("@/lib/http/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/http/client")>()),
  api: {
    get: () => ({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse({ permissions: {}, isSuper: true }),
    }),
  },
}));

vi.mock("@/pages/admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

import { useAuth } from "@/context/AuthProvider";
import { AdminLayout } from "@/pages/Admin";

// 섹션도 인증 값을 읽는 소비자다(캐시가 비워진 뒤 다시 그려져 observer 가 새 쿼리를 만든다).
function SectionProbe() {
  useAuth();
  const { data } = useQuery({
    queryKey: ["probe-section-list"],
    queryFn: async () => {
      state.sectionRequests += 1;
      return "rows";
    },
  });
  return <div>{data ?? "loading"}</div>;
}

describe("AdminLayout 로그아웃 뒤", () => {
  beforeEach(() => {
    state.userId = "u1";
    state.sectionRequests = 0;
  });

  it("세션이 끝나 캐시가 비워져도 섹션이 다시 요청하지 않는다", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    function Tree() {
      return (
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/admin/probe"]}>
            <Routes>
              <Route path="/admin" element={<AdminLayout />}>
                <Route path="probe" element={<SectionProbe />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    }
    render(<Tree />);
    expect(await screen.findByText("rows")).toBeInTheDocument();
    expect(state.sectionRequests).toBe(1);

    await act(async () => {
      queryClient.clear();
      state.setUserId(null);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(state.sectionRequests).toBe(1);
  });
});
