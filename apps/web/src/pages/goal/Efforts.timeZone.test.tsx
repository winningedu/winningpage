import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/lib/queryClient";
import Efforts from "@/pages/goal/Efforts";

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student-1" }),
}));

const api = vi.hoisted(() => ({
  fetchGoalStudent: vi.fn(),
  fetchGoalPlanTasks: vi.fn(),
  fetchGoalWorkbooks: vi.fn(),
  fetchGoalTimer: vi.fn(),
  addGoalTimerSubject: vi.fn(),
  createGoalWorkbook: vi.fn(),
  deleteGoalWorkbook: vi.fn(),
  shelveGoalWorkbook: vi.fn(),
  updateGoalWorkbook: vi.fn(),
}));
vi.mock("@/lib/goalApi", () => api);

// 2026-11-22T15:30Z = 서울 11/23, 로스앤젤레스 11/22. 브라우저 시간대와 무관하게
// 학생 시간대의 오늘로 연결된 계획 과제를 조회한다.
describe("Efforts: 오늘 연결 과제 조회 범위", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-22T15:30:00Z"));
    queryClient.clear();
    for (const fn of Object.values(api)) fn.mockReset();
    api.fetchGoalWorkbooks.mockResolvedValue({
      kind: "success",
      workbooks: [],
    });
    api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
    api.fetchGoalPlanTasks.mockResolvedValue({ kind: "success", tasks: [] });
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["Asia/Seoul", "2026-11-23"],
    ["America/Los_Angeles", "2026-11-22"],
  ])("%s 학생은 %s 하루치를 조회한다", async (timeZone, today) => {
    api.fetchGoalStudent.mockResolvedValue({
      kind: "onboarded",
      student: { timeZone },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Efforts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(api.fetchGoalPlanTasks).toHaveBeenCalledWith({
        from: today,
        to: today,
      }),
    );
  });

  it("학생 응답에 timeZone이 없으면(미온보딩) 오늘을 계산하지 않고 조회하지 않는다", async () => {
    api.fetchGoalStudent.mockResolvedValue({ kind: "not-onboarded" });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Efforts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(api.fetchGoalStudent).toHaveBeenCalled());
    await waitFor(() => expect(api.fetchGoalWorkbooks).toHaveBeenCalled());
    expect(api.fetchGoalPlanTasks).not.toHaveBeenCalled();
  });
});

describe("Efforts: 최초 로드", () => {
  beforeEach(() => {
    queryClient.clear();
    for (const fn of Object.values(api)) fn.mockReset();
    api.fetchGoalStudent.mockResolvedValue({ kind: "not-onboarded" });
    api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
    api.fetchGoalPlanTasks.mockResolvedValue({ kind: "success", tasks: [] });
  });

  function renderEfforts() {
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Efforts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("문제집 목록 조회가 실패하면 안내 문구를 보인다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    api.fetchGoalWorkbooks.mockResolvedValue({ kind: "error" });
    renderEfforts();
    expect(
      await screen.findByText(/문제집 목록을 불러오지 못했습니다/),
    ).toBeInTheDocument();
    errorSpy.mockRestore();
  });

  it("문제집 목록을 불러와 제목을 보인다", async () => {
    api.fetchGoalWorkbooks.mockResolvedValue({
      kind: "success",
      workbooks: [
        {
          id: 7,
          subject: "korean",
          title: "수능특강 독서",
          currentPage: 10,
          totalPages: 100,
          status: "reading",
          shelvedAt: null,
        },
      ],
    });
    renderEfforts();
    expect(
      await screen.findByDisplayValue("수능특강 독서"),
    ).toBeInTheDocument();
  });

  it("타이머의 노출 과목 목록으로 카드를 정한다", async () => {
    api.fetchGoalWorkbooks.mockResolvedValue({
      kind: "success",
      workbooks: [],
    });
    api.fetchGoalTimer.mockResolvedValue({
      kind: "success",
      summary: { visibleSubjects: ["korean"] },
    });
    renderEfforts();
    await waitFor(() => expect(api.fetchGoalTimer).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getAllByText("+ 문제집 추가")).toHaveLength(1),
    );
  });
});
