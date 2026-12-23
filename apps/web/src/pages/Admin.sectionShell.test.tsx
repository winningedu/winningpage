import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hang: false }));

// 어떤 체인이든 끝에서 await 하면 빈 결과를 주고, hang 이면 끝내 풀리지 않는 가짜 supabase.
function chain() {
  const result = { data: [], count: 0, error: null };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") {
          return (resolve: (value: unknown) => void) => {
            if (!state.hang) resolve(result);
          };
        }
        return () => proxy;
      },
    },
  );
  return proxy;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => chain(),
    rpc: () => chain(),
    auth: {
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  fetchSectionList: vi.fn(() =>
    state.hang
      ? new Promise<never>(() => {})
      : Promise.resolve({ items: [], total: 0 }),
  ),
}));

vi.mock("@/pages/admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

// 대시보드 내용(서버 조회)은 hq-dashboard 테스트가 본다. 여기서는 섹션 셸만 본다.
vi.mock("@/pages/admin/hq-dashboard/TenantOverview", () => ({
  default: () => null,
}));
vi.mock("@/pages/admin/hq-dashboard/LoginSection", () => ({
  default: () => null,
}));
vi.mock("@/pages/admin/hq-dashboard/TrendSection", () => ({
  default: () => null,
}));
vi.mock("@/pages/admin/hq-dashboard/B2cSection", () => ({
  default: () => null,
}));

import { AdminSectionRoute } from "@/pages/Admin";

function renderSection(section: string) {
  // 방문 분석 화면이 react-query 로 읽어서 provider 가 필요하다.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/admin/${section}`]}>
        <AdminSectionRoute section={section} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Admin 섹션 셸", () => {
  it("config 탭은 링크로 렌더되고 현재 섹션 탭에만 aria-current 가 붙는다", async () => {
    state.hang = false;
    renderSection("admissionSusiJungsi");

    const nav = await screen.findByRole("navigation", { name: "섹션 탭" });
    const links = within(nav).getAllByRole("link");
    expect(links.length).toBeGreaterThan(1);
    const current = links.filter(
      (link) => link.getAttribute("aria-current") === "page",
    );
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/admin/admissionSusiJungsi");
  });

  it.each([
    ["hqDashboard", "대시보드"],
    ["webAnalytics", "방문 분석"],
  ])("%s 섹션은 화면 제목을 그린다", async (section, heading) => {
    state.hang = false;
    renderSection(section);

    expect(
      await screen.findByRole("heading", { level: 1, name: heading }),
    ).toBeInTheDocument();
  });

  it("불러오는 동안 로딩 문구가 role=status 안에 있다", async () => {
    state.hang = true;
    renderSection("banners");

    expect(
      await screen.findByRole("status", {
        name: "배너 관리 목록을 불러오는 중입니다.",
      }),
    ).toBeInTheDocument();
  });
});
