// 보기 권한(view) 관리자에게는 쓰기 동작(등록, 수정, 삭제, 저장)을 그리지 않는다.
// 서버(R2)가 view 의 쓰기를 403 으로 막으므로 버튼을 눌러 봐야 실패만 본다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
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

const notice = {
  id: 1,
  title: "공지 하나",
  created_at: "2026-11-01T00:00:00Z",
  is_active: true,
};

beforeEach(() => {
  state.permissions = {};
  state.isSuper = false;
  state.rows = [];
});

describe("엔진 섹션의 쓰기 동작", () => {
  it("view 권한이면 등록, 삭제 버튼이 없고 행 버튼은 상세 보기다", async () => {
    state.permissions = { notices: "view" };
    state.rows = [notice];
    renderInLayout("notices");

    expect(
      await screen.findByRole("button", { name: "상세 보기" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /등록/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
    expect(screen.queryByRole("button", { name: "수정" })).toBeNull();
  });

  it("edit 권한이면 등록, 수정, 삭제 버튼이 보인다", async () => {
    state.permissions = { notices: "edit" };
    state.rows = [notice];
    renderInLayout("notices");

    expect(
      await screen.findByRole("button", { name: "수정" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /등록/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "삭제" })).toBeInTheDocument();
  });

  it("view 권한이면 지식 DB 의 일괄 등록 패널과 검토 완료 버튼이 없다", async () => {
    state.permissions = { winningSuhaengTopicDb: "view" };
    state.rows = [{ id: 1, title: "주제", knowledge_type: "topic_pattern" }];
    renderInLayout("winningSuhaengTopicDb");

    await screen.findByRole("button", { name: "상세 보기" });
    expect(screen.queryByText("엑셀 일괄 등록")).toBeNull();
    expect(screen.queryByRole("button", { name: "검토 완료" })).toBeNull();
  });

  it("edit 권한이면 지식 DB 의 일괄 등록 패널과 검토 완료 버튼이 보인다", async () => {
    state.permissions = { winningSuhaengTopicDb: "edit" };
    state.rows = [{ id: 1, title: "주제", knowledge_type: "topic_pattern" }];
    renderInLayout("winningSuhaengTopicDb");

    await screen.findByRole("button", { name: "수정" });
    expect(screen.getByText("엑셀 일괄 등록")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "검토 완료" }),
    ).toBeInTheDocument();
  });

  it("view 권한이면 환불 신청의 처리 버튼이 없고 상세만 있다", async () => {
    state.permissions = { refundRequests: "view" };
    state.rows = [{ id: 1, order_id: "o1", amount: 1000, status: "requested" }];
    renderInLayout("refundRequests");

    // 구 수정 양식 진입점은 없고 상세 창만 연다(REV-02-1#2).
    await screen.findByRole("button", { name: "상세" });
    expect(screen.queryByRole("button", { name: "상세 보기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "검토 시작" })).toBeNull();
  });

  it("edit 권한이면 상태에 맞는 처리 버튼이 보이고 환불완료로 바로 바꾸는 버튼은 없다", async () => {
    state.permissions = { refundRequests: "edit" };
    state.rows = [{ id: 1, order_id: "o1", amount: 1000, status: "requested" }];
    renderInLayout("refundRequests");

    expect(
      await screen.findByRole("button", { name: "검토 시작" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /환불완료/ })).toBeNull();
    // 수정 양식과 삭제는 수정 권한이 있어도 없다(REV-02-1#2, REV-02#5).
    expect(screen.queryByRole("button", { name: "수정" })).toBeNull();
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
  });

  it("view 권한이면 대장의 현금처리중 줄에 완료 처리가 없다", async () => {
    state.permissions = { refundLedger: "view" };
    state.rows = [{ id: 1, status: "cash_pending" }];
    renderInLayout("refundLedger");

    await screen.findByRole("button", { name: "상세" });
    expect(screen.queryByRole("button", { name: "완료 처리" })).toBeNull();
  });

  it("대장 수정 권한만 있고 환불 신청은 보기 권한이면 대장에 완료 처리가 없다", async () => {
    state.permissions = { refundLedger: "edit", refundRequests: "view" };
    state.rows = [{ id: 1, status: "cash_pending" }];
    renderInLayout("refundLedger");

    await screen.findByRole("button", { name: "상세" });
    expect(screen.queryByRole("button", { name: "완료 처리" })).toBeNull();
  });

  it("환불 신청 수정 권한이 있으면 대장이 보기 권한이어도 완료 처리가 보인다", async () => {
    state.permissions = { refundLedger: "view", refundRequests: "edit" };
    state.rows = [{ id: 1, status: "cash_pending" }];
    renderInLayout("refundLedger");

    expect(
      await screen.findByRole("button", { name: "완료 처리" }),
    ).toBeInTheDocument();
  });

  it("권한 맵에 없는 메뉴는 쓰기 동작을 닫는다(fail-closed)", async () => {
    state.isSuper = false;
    state.permissions = {};
    state.rows = [notice];
    renderInLayout("notices");

    expect(
      await screen.findByRole("button", { name: "상세 보기" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /등록/ })).toBeNull();
  });

  it("view 권한이면 모집요강 대학명 셀과 관리 열에서 메타 수정 창을 열 수 없다", async () => {
    state.permissions = { admissionGuidelines: "view" };
    state.rows = [
      { id: 1, university_name: "가나대학교", admission_year: 2026 },
    ];
    renderInLayout("admissionGuidelines");

    expect(await screen.findByText("가나대학교")).toBeInTheDocument();
    expect(screen.queryByTitle("대학 정보 수정 창 열기")).toBeNull();
    expect(screen.queryByRole("button", { name: "메타 정보 수정" })).toBeNull();
  });

  it("edit 권한이면 모집요강 대학명 셀과 관리 열에서 메타 수정 창을 연다", async () => {
    state.permissions = { admissionGuidelines: "edit" };
    state.rows = [
      { id: 1, university_name: "가나대학교", admission_year: 2026 },
    ];
    renderInLayout("admissionGuidelines");

    expect(
      await screen.findByTitle("대학 정보 수정 창 열기"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "메타 정보 수정" }),
    ).toBeInTheDocument();
  });
});
