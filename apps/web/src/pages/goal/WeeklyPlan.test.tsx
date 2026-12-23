import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { getWeekDates } from "@winning/core/goal/planUtils.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fetchGoalPlanTasks } from "@/lib/goalApi";
import { queryClient } from "@/lib/queryClient";
import WeeklyPlan from "@/pages/goal/WeeklyPlan";

const createGoalPlanTask = vi.hoisted(() => vi.fn());

const studentZone = vi.hoisted(() => ({ value: "Asia/Seoul" }));
vi.mock("@/hooks/useStudentTimeZone", () => ({
  useStudentTimeZone: () => studentZone.value,
}));

vi.mock("@/lib/goalApi", () => ({
  fetchGoalPlanTasks: vi.fn().mockResolvedValue({ kind: "success", tasks: [] }),
  fetchGoalWorkbooks: vi
    .fn()
    .mockResolvedValue({ kind: "success", workbooks: [] }),
  deleteGoalPlanTask: vi.fn(),
  createGoalPlanTask,
}));

function renderPlan() {
  return render(
    <QueryClientProvider client={queryClient}>
      <WeeklyPlan />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient.clear();
});

describe("WeeklyPlan 선택요일반복 펼침", () => {
  beforeEach(() => {
    createGoalPlanTask.mockReset();
    createGoalPlanTask.mockResolvedValue({ kind: "success" });
  });

  test("화 목을 고르면 표시 중인 주의 그 2일에만 과제를 만든다", async () => {
    renderPlan();
    fireEvent.click((await screen.findAllByText("+ 추가"))[0]!);
    fireEvent.click(screen.getByRole("radio", { name: "수학" }));
    fireEvent.change(screen.getByLabelText("할 일", { exact: false }), {
      target: { value: "미적분" },
    });
    fireEvent.change(screen.getByLabelText("일정"), {
      target: { value: "선택요일반복" },
    });
    for (const name of ["화", "목"]) {
      fireEvent.click(screen.getByRole("checkbox", { name }));
    }
    fireEvent.click(screen.getByRole("button", { name: "과제 추가하기" }));

    const week = getWeekDates(0, new Date(), "Asia/Seoul");
    await vi.waitFor(() => {
      expect(
        createGoalPlanTask.mock.calls.map(([arg]) => arg.planDate),
      ).toEqual([week[1], week[3]]);
    });
  });
});

describe("WeeklyPlan 학생 시간대의 이번 주", () => {
  afterEach(() => {
    vi.useRealTimers();
    studentZone.value = "Asia/Seoul";
  });

  test.each([
    ["Asia/Seoul", "2026-11-23", "2026-11-29"],
    ["America/Los_Angeles", "2026-11-16", "2026-11-22"],
  ])("%s 학생의 주는 %s부터 %s까지 조회한다", async (zone, from, to) => {
    // 2026-11-22T15:30Z = 서울 월요일 00:30, 로스앤젤레스 일요일 07:30
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-22T15:30:00Z"));
    studentZone.value = zone;
    renderPlan();
    await vi.waitFor(() =>
      expect(fetchGoalPlanTasks).toHaveBeenCalledWith({ from, to }),
    );
  });
});

describe("WeeklyPlan 주 이동", () => {
  test("다음 주로 이동하면 불러오는 중 표시를 거쳐 그 주를 조회한다", async () => {
    const pending: Array<(value: unknown) => void> = [];
    vi.mocked(fetchGoalPlanTasks).mockClear();
    renderPlan();
    await vi.waitFor(() => expect(fetchGoalPlanTasks).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(screen.queryByText(/불러오는 중/)).not.toBeInTheDocument(),
    );

    vi.mocked(fetchGoalPlanTasks).mockImplementationOnce(
      () => new Promise((resolve) => pending.push(resolve)) as never,
    );
    fireEvent.click(screen.getByRole("button", { name: "다음 주" }));
    expect(screen.getByText(/주간 계획을 불러오는 중/)).toBeInTheDocument();

    const nextWeek = getWeekDates(1, new Date(), "Asia/Seoul");
    await vi.waitFor(() =>
      expect(fetchGoalPlanTasks).toHaveBeenLastCalledWith({
        from: nextWeek[0],
        to: nextWeek[6],
      }),
    );
    pending[0]?.({ kind: "success", tasks: [] });
    await vi.waitFor(() =>
      expect(screen.queryByText(/불러오는 중/)).not.toBeInTheDocument(),
    );
  });
});
