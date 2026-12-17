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
    get: (path: string) => ({
      json: async (schema: { parse: (v: unknown) => unknown }) =>
        schema.parse(
          path === "admin/refund-requests/counts"
            ? { waiting: 3, completed: 4 }
            : { permissions: state.permissions, isSuper: state.isSuper },
        ),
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
function bodyRow(index: number): HTMLElement {
  const row = bodyRows()[index];
  if (!row) throw new Error(`no body row ${index}`);
  return row;
}

beforeEach(() => {
  state.permissions = { refundRequests: "edit" };
  state.isSuper = false;
  state.rows = [{ ...base, id: 1 }, approved];
});

it("REV-02#3.4: 대기, 완료 상태 박스는 목록 맨 위에 있고 검색어와 상태 필터를 따르지 않는다", async () => {
  renderInLayout("refundRequests");
  const waiting = await screen.findByText("대기 3건");
  const filter = screen.getByRole("combobox", { name: "전체 상태" });
  expect(
    waiting.compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  fireEvent.change(filter, { target: { value: "approved" } });

  expect(screen.getByText("대기 3건")).toBeInTheDocument();
  expect(screen.getByText("완료 4건")).toBeInTheDocument();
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

it("REV-02#4.1, REV-02#4.3: 환불 신청 검색 칸에 수강자명이나 주문번호를 넣고 검색을 누르면 그 건만 보인다", async () => {
  renderInLayout("refundRequests");
  await screen.findByText("김수강");
  const input = screen.getByRole("textbox", { name: "환불 신청 검색" });

  fireEvent.change(input, { target: { value: "박승인" } });
  fireEvent.click(screen.getByRole("button", { name: "검색" }));

  expect(bodyRows()).toHaveLength(1);
  expect(screen.getByText("박승인")).toBeInTheDocument();

  fireEvent.change(input, { target: { value: "ORD-1" } });
  fireEvent.click(screen.getByRole("button", { name: "검색" }));

  expect(bodyRows()).toHaveLength(1);
  expect(screen.getByText("김수강")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "초기화" })).toBeInTheDocument();
  expect(document.body).toHaveTextContent("전체 1건");
});

it("REV-02#5.2, REV-02#7.1: 환불처리할 수 있는 건은 수강자명 칸을 눌러도 환불 금액 계산이 그 건으로 열린다", async () => {
  renderInLayout("refundRequests");
  await screen.findByText("김수강");

  // 접수 건은 아직 환불처리를 할 수 없어 이름이 버튼이 아니다.
  expect(screen.queryByRole("button", { name: "김수강" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "박승인" }));

  expect(
    await screen.findByRole("dialog", { name: "환불 금액 계산" }),
  ).toBeInTheDocument();
});

it("REV-02#7.1: 환불 신청 수정 권한이 없으면 수강자명 칸은 글자다", async () => {
  state.permissions = { refundRequests: "view" };
  renderInLayout("refundRequests");

  await screen.findByText("박승인");
  expect(screen.queryByRole("button", { name: "박승인" })).toBeNull();
});

it("P6: 환불 신청 상태 칸은 글자를 가진 Badge 이고 수정 권한과 상관없이 같다", async () => {
  state.permissions = { refundRequests: "view" };
  renderInLayout("refundRequests");

  await screen.findByText("박승인");
  const badge = within(bodyRow(1)).getByText("승인");
  expect(badge.getAttribute("data-slot")).toBe("badge");
  expect(badge.className).toContain("bg-surface-success");
  expect(within(bodyRow(0)).getByText("접수").className).toContain(
    "bg-surface-info",
  );
});

it("P6: 환불 처리 대장 상태 칸도 Badge 다", async () => {
  state.permissions = { refundLedger: "view" };
  state.rows = [
    { ...base, id: 3, student_name: "최대장", status: "completed" },
    { ...base, id: 4, student_name: "정현금", status: "cash_pending" },
  ];
  renderInLayout("refundLedger");

  await screen.findByText("최대장");
  const done = within(bodyRow(0)).getByText("처리완료");
  expect(done.getAttribute("data-slot")).toBe("badge");
  expect(done.className).toContain("bg-surface-success");
  expect(within(bodyRow(1)).getByText("현금처리중").className).toContain(
    "bg-surface-warning",
  );
});

it.each([
  ["refundRequests", ["납부금액(원)", "환불신청금액(원)"]],
  ["refundLedger", ["납부금액(원)", "환불금액(원)"]],
])(
  "U3: %s 표의 금액 열은 머리글에 (원)을 적고 셀에는 숫자만 둔다",
  async (section, headers) => {
    state.permissions = { [section]: "view" };
    state.rows = [
      {
        ...base,
        id: 5,
        paid_amount: 12000,
        amount: 8000,
        refund_amount: 8000,
      },
    ];
    renderInLayout(section);
    await screen.findByText("김수강");

    for (const name of headers) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    const row = within(bodyRow(0));
    expect(row.getByRole("cell", { name: "12,000" })).toBeInTheDocument();
    expect(row.getByRole("cell", { name: "8,000" })).toBeInTheDocument();
  },
);

it.each([
  [
    "refundRequests",
    "고객이 접수한 환불 요청입니다. 검토, 승인 또는 반려, 환불 처리 순서로 진행하며, 처리 완료 시 환불 처리 대장에 자동 반영됩니다.",
  ],
  [
    "refundLedger",
    "실제로 환불이 완료(또는 진행 중)된 건의 기록입니다. 온라인 신청 건과 전화 등 수기 접수 건이 함께 관리됩니다.",
  ],
])("U7: %s 화면은 제목 아래에 설명 한 줄을 둔다", async (section, text) => {
  state.permissions = { [section]: "view" };
  renderInLayout(section);
  await screen.findByText("김수강");

  const description = screen.getByText(text);
  expect(description).toHaveClass("text-muted-foreground", "text-sm");
  expect(description.previousElementSibling?.tagName).toBe("H1");
});
