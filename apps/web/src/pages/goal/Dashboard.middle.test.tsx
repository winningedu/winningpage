// 중학생 대시보드: 내신 카드는 원점수, 모의고사 추가 없음.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "@/pages/goal/Dashboard";

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student-1" }),
}));

const api = vi.hoisted(() => ({
  fetchGoalStudent: vi.fn(),
  fetchTodayGoalRecord: vi.fn(),
  fetchGoalAdvice: vi.fn(),
  fetchGoalRanking: vi.fn(),
  fetchGoalSchedules: vi.fn(),
  fetchGoalTimer: vi.fn(),
  fetchGoalGrades: vi.fn(),
  addGoalGrade: vi.fn(),
}));
vi.mock("@/lib/goalApi", () => api);

// 성적 카드만 보므로 나머지 카드는 비운다.
vi.mock("@/lib/goal/targetUniversities", () => ({
  mapTargetUniversities: () => [],
}));
vi.mock("@/components/goal/dashboard/AchievementChart", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/AdviceCard", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/DashboardPageHeader", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/RankingRail", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/ScheduleRail", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/StudyPlanRail", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/TargetUniversityRail", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/TodayGoalCard", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/TomorrowPlanCard", () => ({
  default: () => null,
}));

function mockStudent({
  profile = { schoolType: "중학교", grade: "중3" },
  scores = {},
  naesinInput = null as object | null,
  targets = { min: {}, ideal: {} } as object,
} = {}) {
  api.fetchGoalStudent.mockResolvedValue({
    kind: "onboarded",
    student: {
      timeZone: "Asia/Seoul",
      weeklySchedule: null,
      profile,
      scores,
      naesinInput,
      targets,
      probabilityHistory: [],
    },
  });
}

function renderDashboard() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const cardOf = async (title: string) =>
  (await screen.findByRole("heading", { name: title })).closest(
    "div.rounded-xl",
  ) as HTMLElement;

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.fetchTodayGoalRecord.mockResolvedValue({ kind: "error" });
  api.fetchGoalAdvice.mockResolvedValue({ kind: "error" });
  api.fetchGoalRanking.mockResolvedValue({ kind: "error" });
  api.fetchGoalSchedules.mockResolvedValue({ kind: "error" });
  api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
  api.fetchGoalGrades.mockResolvedValue({
    kind: "ok",
    naesinRecords: [],
    mockRecords: [],
  });
});

describe("Dashboard 중학생 성적 카드", () => {
  it("내신 성적 추가는 원점수 칸이다", async () => {
    mockStudent();
    renderDashboard();
    const card = await cardOf("내신");
    fireEvent.click(within(card).getByRole("button", { name: /성적 추가/ }));
    expect(await screen.findByLabelText("역사")).toBeInTheDocument();
  });

  it("모의고사 성적 추가 버튼이 없다", async () => {
    mockStudent();
    renderDashboard();
    const card = await cardOf("모의고사");
    expect(
      within(card).queryByRole("button", { name: /성적 추가/ }),
    ).toBeNull();
  });

  it("고등학생은 모의고사 성적 추가 버튼이 있다", async () => {
    mockStudent({ profile: { schoolType: "일반고", grade: "고1" } });
    renderDashboard();
    const card = await cardOf("모의고사");
    expect(
      within(card).getByRole("button", { name: /성적 추가/ }),
    ).toBeInTheDocument();
  });
});

describe("Dashboard 중학생 내신 카드", () => {
  it("원점수를 먼저 보인다", async () => {
    mockStudent({
      scores: { convertedGrade: 4.78 },
      naesinInput: { priorNaesinGrade: "80" },
    });
    renderDashboard();
    const card = await cardOf("내신");
    expect(card).toHaveTextContent("80점");
    expect(card).not.toHaveTextContent("등급");
  });

  it("목표까지 격차는 점수와 환산 등급을 함께 보인다", async () => {
    mockStudent({
      scores: { convertedGrade: 4.78 },
      naesinInput: { priorNaesinGrade: "80" },
      targets: { min: { naesinCut: 2.5 }, ideal: { naesinCut: 1.5 } },
    });
    renderDashboard();
    expect(
      await screen.findByText(
        "현재 80점 (9등급제 환산 4.78등급) \u2192 최소 2.50등급 / 이상 1.50등급",
      ),
    ).toBeInTheDocument();
  });
});
