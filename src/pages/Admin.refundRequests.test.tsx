// 환불 신청 내역 화면의 필터, 검색, 수강자명 칸(REV-02#4, #7).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  permissions: {} as Record<string, "view" | "edit">,
  isSuper: false,
  rows: [] as Record<string, unknown>[],
}));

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
        schema.parse({
          permissions: state.permissions,
          isSuper: state.isSuper,
        }),
    }),
  },
}));

vi.mock("./admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./admin/engine/api")>()),
  fetchSectionList: vi.fn(async () => ({
    items: state.rows,
    total: state.rows.length,
  })),
}));

vi.mock("./admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

import { AdminLayout, AdminSectionRoute } from "./Admin";

function renderInLayout(section: string) {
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
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const base = {
  order_id: "ORD-1",
  order_name: "[이용권] 학습진단",
  student_name: "김수강",
  amount: 8000,
  status: "requested",
  created_at: "2026-12-01T01:00:00Z",
};
const approved = {
  ...base,
  id: 2,
  order_id: "ORD-2",
  student_name: "박승인",
  status: "approved",
};
// 머리글 줄을 뺀 목록 줄.
const bodyRows = () => screen.getAllByRole("row").slice(1);

beforeEach(() => {
  state.permissions = { refundRequests: "edit" };
  state.isSuper = false;
  state.rows = [{ ...base, id: 1 }, approved];
});

it("REV-02#4.2: 상태 필터는 전체 상태, 접수, 검토중, 승인, 반려, 환불완료이고 고른 상태만 보인다", async () => {
  renderInLayout("refundRequests");
  await screen.findByText("김수강");

  const filter = screen.getByRole("combobox", { name: "전체 상태" });
  expect(
    within(filter)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["전체 상태", "접수", "검토중", "승인", "반려", "환불완료"]);

  fireEvent.change(filter, { target: { value: "approved" } });

  expect(await screen.findByText("박승인")).toBeInTheDocument();
  expect(screen.queryByText("김수강")).toBeNull();
  expect(bodyRows()).toHaveLength(1);
});
