import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { getWeekDates } from "@winning/core/goal/planUtils.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchGoalPlanTasks } from "@/lib/goalApi";
import { queryClient } from "@/lib/queryClient";
import WeeklyPlan from "@/pages/goal/WeeklyPlan";

vi.mock("@/hooks/useStudentTimeZone", () => ({
  useStudentTimeZone: () => "Asia/Seoul",
}));

vi.mock("@/lib/goalApi", () => ({
  fetchGoalPlanTasks: vi.fn(),
  fetchGoalWorkbooks: vi
    .fn()
    .mockResolvedValue({ kind: "success", workbooks: [] }),
  deleteGoalPlanTask: vi.fn(),
  createGoalPlanTask: vi.fn(),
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
  vi.mocked(fetchGoalPlanTasks).mockReset();
  vi.mocked(fetchGoalPlanTasks).mockResolvedValue({
    kind: "success",
    tasks: [],
  });
});
afterEach(cleanup);

describe("WeeklyPlan: 조회 동작", () => {
  it("조회가 실패하면 안내 문구를 보인다", async () => {
    vi.mocked(fetchGoalPlanTasks).mockResolvedValue({ kind: "error" } as never);
    renderPlan();

    expect(
      await screen.findByText(/주간 계획을 불러오지 못했습니다/),
    ).toBeInTheDocument();
  });

  it("창에 다시 초점이 와도 조회를 반복하지 않는다", async () => {
    renderPlan();
    await waitFor(() =>
      expect(screen.queryByText(/불러오는 중/)).not.toBeInTheDocument(),
    );

    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchGoalPlanTasks).toHaveBeenCalledTimes(1);
  });

  it("화면에 다시 들어오면 캐시를 쓰지 않고 새로 조회한다", async () => {
    const first = renderPlan();
    await waitFor(() => expect(fetchGoalPlanTasks).toHaveBeenCalledTimes(1));
    first.unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));

    renderPlan();
    await waitFor(() => expect(fetchGoalPlanTasks).toHaveBeenCalledTimes(2));
  });
});

describe("WeeklyPlan: react-query 캐시", () => {
  it("주 단위 기간을 쿼리 키로 보관한다", async () => {
    renderPlan();
    await waitFor(() =>
      expect(screen.queryByText(/불러오는 중/)).not.toBeInTheDocument(),
    );

    const week = getWeekDates(0, new Date(), "Asia/Seoul");
    expect(
      queryClient.getQueryData(["goal", "plan-tasks", week[0], week[6]]),
    ).toEqual({ kind: "success", tasks: [] });
  });
});
