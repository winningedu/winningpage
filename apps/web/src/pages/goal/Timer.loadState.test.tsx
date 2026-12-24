import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { VIRTUAL_DAY_NAMES } from "@winning/core/goal/calc/index.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Timer from "@/pages/goal/Timer";

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student-1" }),
}));

const api = vi.hoisted(() => ({
  fetchGoalStudent: vi.fn(),
  fetchGoalTimer: vi.fn(),
  addGoalTimerSubject: vi.fn(),
  setGoalTimerTarget: vi.fn(),
  startGoalTimer: vi.fn(),
  stopGoalTimer: vi.fn(),
}));
vi.mock("@/lib/goalApi", () => api);

// 목표 시간 계산만 보므로 카드는 받은 props를 글자로 풀어 둔다.
vi.mock("@/components/goal/study/SubjectTimerCard", () => ({
  default: (props: {
    colorKey: string;
    targetHours: number;
    isDefaultTarget: boolean;
  }) => (
    <div data-testid={`card-${props.colorKey}`}>
      {props.targetHours}/{String(props.isDefaultTarget)}
    </div>
  ),
}));
vi.mock("@/components/goal/study/SessionRecordPanel", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/study/TimerSummaryBar", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/study/AddSubjectModal", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/study/AddSubjectButton", () => ({
  default: () => null,
}));
vi.mock("@/components/goal/GoalPageHeader", () => ({ default: () => null }));

function timerSummary(overrides: Record<string, unknown> = {}) {
  return {
    kind: "success",
    summary: {
      date: "2026-12-07",
      serverNow: "2026-12-07T00:00:00.000Z",
      running: null,
      subjects: [],
      totalSeconds: 0,
      targets: [],
      visibleSubjects: ["korean", "math", "english", "science"],
      ...overrides,
    },
  };
}

function studentWithDailyIdeal(ideal: number) {
  return {
    kind: "onboarded",
    student: {
      timeZone: "Asia/Seoul",
      weeklySchedule: Object.fromEntries(
        VIRTUAL_DAY_NAMES.map((name) => [name, { ideal, min: 0 }]),
      ),
    },
  };
}

function renderTimer() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Timer />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
});

describe("Timer 기본 목표 시간과 로드 오류", () => {
  it("저장된 목표가 없는 과목은 오늘 이상 목표를 노출 과목 수로 나눈 값이 기본값이다", async () => {
    api.fetchGoalTimer.mockResolvedValue(
      timerSummary({ targets: [{ subject: "math", targetHours: 3 }] }),
    );
    api.fetchGoalStudent.mockResolvedValue(studentWithDailyIdeal(8));
    renderTimer();

    await vi.waitFor(() =>
      expect(screen.getByTestId("card-korean")).toHaveTextContent("2/true"),
    );
    expect(screen.getByTestId("card-math")).toHaveTextContent("3/false");
  });

  it("학생 응답이 없으면 기본 목표는 0이다", async () => {
    api.fetchGoalTimer.mockResolvedValue(timerSummary());
    api.fetchGoalStudent.mockResolvedValue({ kind: "not-onboarded" });
    renderTimer();

    await vi.waitFor(() => expect(api.fetchGoalTimer).toHaveBeenCalled());
    expect(await screen.findByTestId("card-korean")).toHaveTextContent(
      "0/true",
    );
  });

  it("타이머 조회가 실패하면 안내 문구를 보인다", async () => {
    api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
    api.fetchGoalStudent.mockResolvedValue({ kind: "not-onboarded" });
    renderTimer();

    expect(
      await screen.findByText(/타이머 정보를 불러오지 못했어요/),
    ).toBeInTheDocument();
  });
});
