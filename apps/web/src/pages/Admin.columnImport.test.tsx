// 교육칼럼의 [위닝에듀 칼럼 가져오기] 버튼은 원본 주소가 있는 사이트의 수정 권한자에게만 보인다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  permissions: {} as Record<string, "view" | "edit">,
  columnSourceUrl: undefined as string | undefined,
  rows: [] as Record<string, unknown>[],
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
    get: (path: string) => ({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse(
          path === "admin/column-import"
            ? {
                items: [
                  {
                    id: "source-1",
                    title: "원본 칼럼",
                    category: null,
                    created_at: "2026-12-01T00:00:00Z",
                  },
                ],
              }
            : { permissions: state.permissions, isSuper: false },
        ),
    }),
    post: () => ({
      json: async () => {
        state.rows = [{ id: "new-1", title: "가져온 칼럼", is_active: true }];
        return { id: "new-1", title: "가져온 칼럼" };
      },
    }),
  },
}));

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  fetchSectionList: vi.fn(async () => ({
    items: state.rows,
    total: state.rows.length,
  })),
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
  state.rows = [];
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

  it("가져오면 창을 둔 채 목록을 다시 받는다", async () => {
    renderSection("galleries");
    fireEvent.click(
      await screen.findByRole("button", { name: "위닝에듀 칼럼 가져오기" }),
    );
    fireEvent.click(await screen.findByRole("checkbox", { name: "전체 선택" }));
    fireEvent.click(
      screen.getByRole("button", { name: "임시저장으로 가져오기" }),
    );

    expect(await screen.findByText("가져온 칼럼")).toBeInTheDocument();
    expect(screen.getByText(/1건을 임시저장으로/)).toHaveTextContent(
      "1건을 임시저장으로 가져왔습니다.",
    );
  });
});
