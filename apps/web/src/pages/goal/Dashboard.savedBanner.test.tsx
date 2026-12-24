import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
}));
vi.mock("@/lib/goalApi", () => api);

// 배너 동작만 보므로 무거운 자식 카드는 비운다.
vi.mock("@/lib/goal/targetUniversities", () => ({
  mapTargetUniversities: () => [],
}));
vi.mock("@/lib/goal/gapToTarget", () => ({ buildZoneGapRows: () => [] }));
vi.mock("@/components/goal/dashboard/AchievementChart", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/AdviceCard", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/DashboardPageHeader", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/MockExamCard", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/dashboard/NaesinCard", () => ({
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
vi.mock("@/components/goal/study/GapToTargetCard", () => ({
  default: () => null,
}));

const STUDENT = {
  kind: "onboarded",
  student: {
    timeZone: "Asia/Seoul",
    weeklySchedule: null,
    profile: { schoolType: "일반고", grade: "고2" },
    scores: {},
    targets: { min: {}, ideal: {} },
    probabilityHistory: [],
  },
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="state">{JSON.stringify(location.state)}</div>;
}

function renderDashboard(state: unknown) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[{ pathname: "/app/goal", state }]}>
        <LocationProbe />
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.fetchGoalStudent.mockResolvedValue(STUDENT);
  api.fetchTodayGoalRecord.mockResolvedValue({ kind: "error" });
  api.fetchGoalAdvice.mockResolvedValue({ kind: "error" });
  api.fetchGoalRanking.mockResolvedValue({ kind: "error" });
  api.fetchGoalSchedules.mockResolvedValue({ kind: "error" });
  api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
});
afterEach(() => vi.useRealTimers());

describe("Dashboard 기록 저장 배너", () => {
  it("저장 직후 이동한 state가 있으면 배너를 보이고 state를 지운 뒤 4초 뒤에 숨긴다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderDashboard({ dailyRecordSaved: { idealSusi: 1.234, minSusi: 0.5 } });

    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent("기록을 저장했어요");
    expect(banner).toHaveTextContent("+1.23%p");
    expect(banner).toHaveTextContent("+0.50%p");
    expect(screen.getByTestId("state")).toHaveTextContent("null");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("state가 없으면 배너를 그리지 않는다", async () => {
    renderDashboard(null);
    await vi.waitFor(() => expect(api.fetchGoalStudent).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
