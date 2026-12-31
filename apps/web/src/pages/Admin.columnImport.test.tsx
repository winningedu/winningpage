// 교육칼럼의 [위닝에듀 칼럼 가져오기] 버튼은 원본 주소가 있는 사이트의 수정 권한자에게만 보인다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  permissions: {} as Record<string, "view" | "edit">,
  columnSourceUrl: undefined as string | undefined,
}));

vi.mock("@/config/site", async (importOriginal) => {
  const { site } = await importOriginal<typeof import("@/config/site")>();
  return {
    site: {
      ...site,
      get columnSourceUrl() {
        return state.columnSourceUrl;
      },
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

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "u1" }),
}));

vi.mock("@/lib/http/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/http/client")>()),
  api: {
    get: () => ({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse({ permissions: state.permissions, isSuper: false }),
    }),
  },
}));

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  fetchSectionList: vi.fn(async () => ({ items: [], total: 0 })),
}));

vi.mock("@/pages/admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

import { AdminLayout, AdminSectionRoute } from "@/pages/Admin";

function renderSection(section: string) {
  const router = createMemoryRouter(
    [
      {
        path: "/admin",
        element: <AdminLayout />,
        children: [
          { path: section, element: <AdminSectionRoute section={section} /> },
        ],
      },
    ],
    { initialEntries: [`/admin/${section}`] },
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const button = () =>
  screen.queryByRole("button", { name: "위닝에듀 칼럼 가져오기" });

beforeEach(() => {
  state.permissions = { galleries: "edit", notices: "edit" };
  state.columnSourceUrl = "https://source.test";
});

describe("칼럼 가져오기 버튼", () => {
  it("원본 주소가 있는 사이트의 교육칼럼에 [등록] 과 함께 보인다", async () => {
    renderSection("galleries");

    expect(
      await screen.findByRole("button", { name: "등록" }),
    ).toBeInTheDocument();
    expect(button()).toBeInTheDocument();
  });

  it("원본 주소가 없는 사이트에는 없다", async () => {
    state.columnSourceUrl = undefined;
    renderSection("galleries");

    await screen.findByRole("button", { name: "등록" });
    expect(button()).toBeNull();
  });

  it("다른 메뉴에는 없다", async () => {
    renderSection("notices");

    await screen.findByRole("button", { name: "등록" });
    expect(button()).toBeNull();
  });

  it("보기 권한만 있으면 없다", async () => {
    state.permissions = { galleries: "view" };
    renderSection("galleries");

    await screen.findByText("등록된 데이터가 없습니다.", { exact: false });
    expect(button()).toBeNull();
  });
});
