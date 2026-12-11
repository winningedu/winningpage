import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/lib/queryClient";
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

vi.mock("@/components/goal/study/SubjectTimerCard", () => ({
  default: (props: {
    colorKey: string;
    elapsedSeconds: number;
    running: boolean;
    onToggle: () => void;
  }) => (
    <button
      type="button"
      data-testid={`card-${props.colorKey}`}
      onClick={props.onToggle}
    >
      {props.elapsedSeconds}/{String(props.running)}
    </button>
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
      serverNow: new Date().toISOString(),
      running: null,
      subjects: [{ subject: "korean", seconds: 120 }],
      totalSeconds: 120,
      targets: [],
      visibleSubjects: ["korean", "math"],
      ...overrides,
    },
  };
}

function renderTimer() {
  return render(
    <QueryClientProvider client={queryClient}>
      <Timer />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  api.fetchGoalStudent.mockResolvedValue({ kind: "not-onboarded" });
});
afterEach(cleanup);

const ERROR_TEXT = /타이머 정보를 불러오지 못했어요/;

describe("Timer: 조회 동작", () => {
  it("탭이 다시 보이면 다시 조회하고, 실패하면 이전 카드를 둔 채 안내 문구를 보인다", async () => {
    api.fetchGoalTimer.mockResolvedValue(timerSummary());
    renderTimer();
    await waitFor(() =>
      expect(screen.getByTestId("card-korean")).toHaveTextContent("120/false"),
    );
    expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument();

    api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(await screen.findByText(ERROR_TEXT)).toBeInTheDocument();
    expect(screen.getByTestId("card-korean")).toHaveTextContent("120/false");
    expect(api.fetchGoalTimer).toHaveBeenCalledTimes(2);
  });

  it("실패 뒤 다시 성공하면 안내 문구가 사라진다", async () => {
    api.fetchGoalTimer.mockResolvedValueOnce({ kind: "error" });
    api.fetchGoalTimer.mockResolvedValue(timerSummary());
    renderTimer();
    expect(await screen.findByText(ERROR_TEXT)).toBeInTheDocument();

    document.dispatchEvent(new Event("visibilitychange"));

    await waitFor(() =>
      expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("card-korean")).toBeInTheDocument();
  });

  it("세션 없음이나 권한 없음 응답은 화면을 바꾸지 않는다", async () => {
    api.fetchGoalTimer.mockResolvedValue(timerSummary());
    renderTimer();
    await screen.findByTestId("card-korean");

    api.fetchGoalTimer.mockResolvedValue({ kind: "no-session" });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(api.fetchGoalTimer).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByTestId("card-korean")).toHaveTextContent("120/false");
    expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument();
  });

  it("과목을 시작하면 시작 요청 뒤 요약을 다시 조회한다", async () => {
    api.fetchGoalTimer.mockResolvedValue(timerSummary());
    api.startGoalTimer.mockResolvedValue({ kind: "success" });
    renderTimer();
    const card = await screen.findByTestId("card-math");

    api.fetchGoalTimer.mockResolvedValue(
      timerSummary({
        running: { subject: "math", startedAt: new Date().toISOString() },
      }),
    );
    card.click();

    await waitFor(() =>
      expect(screen.getByTestId("card-math")).toHaveTextContent(/\/true$/),
    );
    expect(api.startGoalTimer).toHaveBeenCalledWith("math");
    expect(api.fetchGoalTimer).toHaveBeenCalledTimes(2);
  });

  it("진행 중 세션의 경과 시간은 서버 시각 기준으로 센다", async () => {
    const now = Date.now();
    api.fetchGoalTimer.mockResolvedValue(
      timerSummary({
        serverNow: new Date(now + 3_600_000).toISOString(),
        running: {
          subject: "math",
          startedAt: new Date(now + 3_600_000 - 90_000).toISOString(),
        },
        subjects: [{ subject: "math", seconds: 10 }],
      }),
    );
    renderTimer();

    await waitFor(() => {
      const text = screen.getByTestId("card-math").textContent ?? "";
      expect(Number.parseInt(text, 10)).toBeGreaterThanOrEqual(100);
    });
  });
});

describe("Timer: react-query 캐시", () => {
  it("타이머 요약을 계정별 쿼리 키로 보관한다", async () => {
    api.fetchGoalTimer.mockResolvedValue(timerSummary());
    renderTimer();
    await screen.findByTestId("card-korean");

    expect(
      queryClient.getQueryData(["goal", "timer", "student-1"]),
    ).toBeDefined();
  });

  it("화면에 들어올 때 한 번만 조회한다", async () => {
    api.fetchGoalTimer.mockResolvedValue(timerSummary());
    renderTimer();
    await screen.findByTestId("card-korean");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(api.fetchGoalTimer).toHaveBeenCalledTimes(1);
  });
});
