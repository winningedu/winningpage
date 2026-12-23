import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { fetchEntryMock } = vi.hoisted(() => ({ fetchEntryMock: vi.fn() }));

const siteState = vi.hoisted(() => ({ b2bMenu: false }));
vi.mock("@/config/site", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/site")>();
  return {
    ...actual,
    site: {
      ...actual.site,
      features: {
        ...actual.site.features,
        get b2bMenu() {
          return siteState.b2bMenu;
        },
      },
    },
  };
});

vi.mock("@/lib/selfeval/api", () => ({
  fetchEntry: fetchEntryMock,
  fetchSessionDetail: vi.fn(),
  pickList: vi.fn(),
}));

vi.mock("@/lib/student-profile/api", () => ({
  studentNameQuery: (userId: string | null) => ({
    queryKey: ["student-profile", "name", userId],
    queryFn: async () => "QA학생",
    enabled: !!userId,
  }),
}));

vi.mock("@/context/SessionContext", () => ({
  useSession: () => ({ userId: "u1" }),
}));

// 공통 헤더와 로딩 오버레이는 라우터 데이터 API, 인증 컨텍스트에 묶여 있어 셸 구조 검증에 필요 없다.
vi.mock("@/components/Header", () => ({
  default: () => <header data-testid="site-header" />,
}));
vi.mock("@/components/b2b/Header", () => ({
  default: ({ showHome }: { showHome?: boolean }) => (
    <header
      data-testid="b2b-header"
      data-show-home={String(Boolean(showHome))}
    />
  ),
}));
vi.mock("@/components/ui/RouteLoadingOverlay", () => ({
  default: () => null,
}));

import SelfevalAppLayout from "@/components/selfeval/SelfevalAppLayout";
import { useSelfevalScreenStep } from "@/components/selfeval/SelfevalShellContext";

function StepOneChild() {
  useSelfevalScreenStep(1);
  return <div>child</div>;
}

afterEach(() => {
  siteState.b2bMenu = false;
});

beforeEach(() => {
  fetchEntryMock.mockReset();
  fetchEntryMock.mockResolvedValue({
    kind: "ok",
    data: {
      ok: true,
      entry: {
        quota: null,
        allowed: true,
        activityCount: 2,
        openSession: null,
        growth: null,
        profile: {
          gradeLabel: "고2",
          semester: 1,
          career: null,
          department: null,
          universities: [],
        },
        replyResent: 0,
        academicYearDefault: 2026,
      },
      sessions: [],
    },
  });
});

function renderLayout() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/app/selfeval"]}>
        <Routes>
          <Route element={<SelfevalAppLayout />}>
            <Route path="/app/selfeval" element={<StepOneChild />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SelfevalAppLayout 렌더 스모크", () => {
  test("b2bMenu 사이트는 B2B 헤더를 그린다", () => {
    siteState.b2bMenu = true;
    renderLayout();
    expect(screen.getByTestId("b2b-header")).toBeInTheDocument();
    expect(screen.getByTestId("b2b-header")).toHaveAttribute(
      "data-show-home",
      "true",
    );
    expect(screen.queryByTestId("site-header")).not.toBeInTheDocument();
  });

  test("헤더, 사이드바, 페이지, 하단 고지를 함께 그린다", () => {
    renderLayout();
    expect(screen.getByTestId("site-header")).toBeInTheDocument();
    expect(screen.getByText("child")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "꼭 알아 두세요" }),
    ).toBeInTheDocument();
    expect(screen.getByText("진행단계")).toBeInTheDocument();
  });

  test("진입 정보가 오면 이름과 학년이 뜨고 시작이 현재 단계다", async () => {
    renderLayout();
    await waitFor(() =>
      expect(screen.getByText("QA학생의 자기평가서")).toBeInTheDocument(),
    );
    expect(screen.getByText("고2")).toBeInTheDocument();
    const current = document.querySelector('li[aria-current="step"]');
    expect(current?.textContent).toContain("시작");
  });
});
