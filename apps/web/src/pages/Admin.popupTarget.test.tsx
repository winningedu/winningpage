// 팝업 관리의 대상 사이트와 대상 역할 칸(ADM-010).

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const engine = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  updateSectionRow: vi.fn(async (..._args: unknown[]) => ({ id: 7 })),
}));

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  fetchSectionList: vi.fn(async () => ({ items: [], total: 0 })),
  fetchSectionRow: vi.fn(async () => engine.row),
  updateSectionRow: engine.updateSectionRow,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

vi.mock("@/pages/admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

import { AdminSectionRoute } from "@/pages/Admin";
import { TestQueryProvider } from "@/pages/admin/engine/testQuery";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

async function editAndSave(target: Record<string, unknown>) {
  engine.row = {
    id: 7,
    is_active: true,
    title: "가을 팝업",
    sort_order: 1,
    ...target,
  };
  render(
    <TestQueryProvider>
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              path: "*",
              element: (
                <SectionEditAccessProvider value={true}>
                  <AdminSectionRoute section="popups" />
                </SectionEditAccessProvider>
              ),
            },
          ],
          { initialEntries: ["/admin/popups/7"] },
        )}
      />
    </TestQueryProvider>,
  );
  const title = await screen.findByDisplayValue("가을 팝업");
  fireEvent.change(title, { target: { value: "겨울 팝업" } });
  fireEvent.click(
    screen.getAllByRole("button", { name: "저장" })[0] as Element,
  );
  await waitFor(() => expect(engine.updateSectionRow).toHaveBeenCalled());
  return engine.updateSectionRow.mock.calls[0]?.[2];
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("팝업 대상 칸", () => {
  it.each([
    ["프리미엄", "parent"],
    ["본 사이트", null],
  ])(
    "기존 팝업(%s, %s)을 열어 저장해도 대상이 그대로다",
    async (site, role) => {
      const payload = await editAndSave({
        target_site: site,
        target_role: role,
      });
      expect(payload).toMatchObject({
        title: "겨울 팝업",
        target_site: site,
        target_role: role,
      });
      expect(screen.getByDisplayValue(site)).toBeInTheDocument();
      expect(
        screen.getByDisplayValue(role ? "학부모" : "모두"),
      ).toBeInTheDocument();
    },
  );

  it("대상 사이트에는 빈 선택지가 없고 대상 역할에는 모두가 있다", async () => {
    await editAndSave({ target_site: "프리미엄" });
    const optionsOf = (value: string) =>
      [...(screen.getByDisplayValue(value) as HTMLSelectElement).options].map(
        (option) => option.text,
      );
    expect(optionsOf("프리미엄")).toEqual(["본 사이트", "프리미엄"]);
    expect(optionsOf("모두")[0]).toBe("모두");
  });

  it("대상 역할을 모두로 바꾸면 빈 문자열이 아니라 비움으로 저장한다", async () => {
    const payload = await editAndSave({
      target_site: "프리미엄",
      target_role: "",
    });
    expect(payload).toMatchObject({ target_role: null });
  });
});
