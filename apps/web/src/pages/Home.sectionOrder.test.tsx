import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import Home from "@/pages/Home";

// 테이블별 행을 돌려주는 가짜 /api/site 응답(siteApi.testkit).
const state = vi.hoisted(() => ({
  failing: [] as string[],
  held: {} as Record<string, Promise<void>>,
  rows: {
    program_categories: [
      {
        id: "svc-1",
        name: "학습진단",
        description: "무료로 경험하는\n위닝 AE시스템",
        link: "/services/learning-diagnosis",
        icon_image_url: "/images/landing/services/learning-diagnosis.png",
        sort_order: 1,
      },
    ],
    home_section_copy: [
      {
        section_key: "acceptance",
        eyebrow: null,
        title_main: "DB큰제목",
        title_sub: "DB중제목",
      },
      {
        section_key: "services",
        eyebrow: "DB라벨",
        title_main: "DB서비스큰제목",
        title_sub: null,
      },
    ],
    university_acceptances: [
      { id: "u-1", name: "서울대학교", track: "general", sort_order: 1 },
    ],
  } as Record<string, unknown[]>,
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/site/siteApi.testkit")).siteApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    state,
  ),
);

vi.mock("@/lib/supabase", () => ({
  supabase: {
    // useMatchedTenantIds 가 세션을 먼저 확인한다(비로그인이면 서버를 부르지 않는다).
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

// 칼럼 칩 목록은 이 테스트의 관심사가 아니다(홈 칼럼 박스는 칩 없이 전체로 그린다).
vi.mock("@/lib/board/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/board/hooks")>()),
  useColumnCategories: () => [],
}));

vi.mock("@/hooks/useHomeMentors", () => ({
  useHomeMentors: () => ({ mentors: [] }),
}));

describe("Home 섹션 순서", () => {
  test("핵심 서비스 섹션이 합격생 섹션보다 먼저 나온다", async () => {
    render(
      <QueryTestProvider>
        <MemoryRouter>
          <Home />
        </MemoryRouter>
      </QueryTestProvider>,
    );
    const services = await screen.findByRole("region", { name: "핵심 서비스" });
    const acceptance = await screen.findByRole("region", { name: "합격생" });
    expect(
      services.compareDocumentPosition(acceptance) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  test("섹션 제목은 home_section_copy 행으로 렌더하고 행이 없으면 렌더하지 않는다", async () => {
    render(
      <QueryTestProvider>
        <MemoryRouter>
          <Home />
        </MemoryRouter>
      </QueryTestProvider>,
    );
    expect(await screen.findByText("DB큰제목")).toBeInTheDocument();
    expect(screen.getByText("DB중제목")).toBeInTheDocument();
    expect(screen.getByText("DB라벨")).toBeInTheDocument();
    expect(screen.getByText("DB서비스큰제목")).toBeInTheDocument();
    expect(screen.queryByText("진학의 순간들을")).toBeNull();
    expect(screen.queryByText("인서울부터 과기원까지")).toBeNull();
  });
});
