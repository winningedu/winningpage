import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { postSessionMock } = vi.hoisted(() => ({ postSessionMock: vi.fn() }));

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

vi.mock("@/lib/inquiry/api", () => ({
  postSession: postSessionMock,
  fetchReports: vi.fn(),
  fetchSessionDetail: vi.fn(),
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

import InquiryAppLayout from "@/components/inquiry/InquiryAppLayout";
import { useInquiryScreenStep } from "@/components/inquiry/InquiryShellContext";

function StepOneChild() {
  useInquiryScreenStep(1);
  return <div>child</div>;
}

afterEach(() => {
  siteState.b2bMenu = false;
});

beforeEach(() => {
  postSessionMock.mockReset();
  postSessionMock.mockResolvedValue({
    kind: "ok",
    data: {
      ok: true,
      session: null,
      profile: { gradeLabel: "고2", semester: 2, career: null },
      quota: {
        quotaTotal: 10,
        quotaUsed: 3,
        quotaRemaining: 7,
        planEndsAt: null,
        planLabel: null,
      },
      handoff: null,
      records: [],
      subjectCounts: [],
      assets: [],
      topics: [],
      gradeNote: null,
      replyResent: false,
    },
  });
});

function renderLayout() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/app/inquiry"]}>
        <Routes>
          <Route element={<InquiryAppLayout />}>
            <Route path="/app/inquiry" element={<StepOneChild />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("InquiryAppLayout 렌더 스모크", () => {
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

  test("부트스트랩이 오면 사이드바에 이름과 학년이 뜨고 정보 입력이 현재 단계다", async () => {
    renderLayout();
    await waitFor(() =>
      expect(screen.getByText("QA학생의 심화탐구")).toBeInTheDocument(),
    );
    expect(screen.getByText("고2")).toBeInTheDocument();
    const current = document.querySelector('li[aria-current="step"]');
    expect(current?.textContent).toContain("정보 입력");
  });
});
