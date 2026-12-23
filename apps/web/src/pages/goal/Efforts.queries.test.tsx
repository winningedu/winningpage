import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSubjectLabel } from "@/components/goal/subjectTokens";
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

const KOREAN_BOOK = {
  id: 7,
  subject: "korean",
  title: "수능특강 독서",
  currentPage: 10,
  totalPages: 100,
  status: "reading",
  shelvedAt: null,
};

function renderEfforts() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Efforts />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  api.fetchGoalStudent.mockResolvedValue({ kind: "not-onboarded" });
  api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
  api.fetchGoalPlanTasks.mockResolvedValue({ kind: "success", tasks: [] });
  api.fetchGoalWorkbooks.mockResolvedValue({
    kind: "success",
    workbooks: [KOREAN_BOOK],
  });
});
afterEach(cleanup);

describe("Efforts: 조회 동작", () => {
  it("쓰기 뒤에 목록을 다시 조회해 화면을 갱신한다", async () => {
    api.deleteGoalWorkbook.mockResolvedValue({ kind: "success" });
    renderEfforts();
    await screen.findByDisplayValue("수능특강 독서");

    api.fetchGoalWorkbooks.mockResolvedValue({
      kind: "success",
      workbooks: [],
    });
    fireEvent.click(screen.getByLabelText("문제집 삭제"));
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    await waitFor(() =>
      expect(
        screen.queryByDisplayValue("수능특강 독서"),
      ).not.toBeInTheDocument(),
    );
    expect(api.deleteGoalWorkbook).toHaveBeenCalledWith(7);
    expect(api.fetchGoalWorkbooks).toHaveBeenCalledTimes(2);
  });

  it("다시 조회가 실패하면 이전 목록을 그대로 두고 안내 문구를 보인다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    api.deleteGoalWorkbook.mockResolvedValue({ kind: "success" });
    renderEfforts();
    await screen.findByDisplayValue("수능특강 독서");

    api.fetchGoalWorkbooks.mockResolvedValue({ kind: "error" });
    fireEvent.click(screen.getByLabelText("문제집 삭제"));
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    expect(
      await screen.findByText(/문제집 목록을 불러오지 못했습니다/),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("수능특강 독서")).toBeInTheDocument();
    errorSpy.mockRestore();
  });

  it("타이머 조회가 실패하면 기본 과목 카드를 보인다", async () => {
    renderEfforts();
    await waitFor(() => expect(api.fetchGoalTimer).toHaveBeenCalled());
    expect(await screen.findAllByText("+ 문제집 추가")).toHaveLength(4);
  });

  it("과목을 추가하면 노출 과목을 다시 조회해 카드를 늘린다", async () => {
    api.fetchGoalTimer.mockResolvedValue({
      kind: "success",
      summary: { visibleSubjects: ["korean"] },
    });
    api.addGoalTimerSubject.mockResolvedValue({ kind: "success" });
    renderEfforts();
    await waitFor(() =>
      expect(screen.getAllByText("+ 문제집 추가")).toHaveLength(1),
    );

    api.fetchGoalTimer.mockResolvedValue({
      kind: "success",
      summary: { visibleSubjects: ["korean", "math"] },
    });
    fireEvent.click(screen.getByText("+ 과목 추가하기"));
    fireEvent.click(
      await screen.findByRole("button", { name: getSubjectLabel("math") }),
    );

    await waitFor(() =>
      expect(screen.getAllByText("+ 문제집 추가")).toHaveLength(2),
    );
    expect(api.addGoalTimerSubject).toHaveBeenCalledWith("math");
    expect(api.fetchGoalTimer).toHaveBeenCalledTimes(2);
  });

  it("창에 다시 초점이 와도 조회를 반복하지 않는다", async () => {
    renderEfforts();
    await screen.findByDisplayValue("수능특강 독서");
    await waitFor(() => expect(api.fetchGoalTimer).toHaveBeenCalled());

    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(api.fetchGoalWorkbooks).toHaveBeenCalledTimes(1);
    expect(api.fetchGoalTimer).toHaveBeenCalledTimes(1);
  });

  it("화면에 다시 들어오면 캐시를 쓰지 않고 새로 조회한다", async () => {
    const first = renderEfforts();
    await screen.findByDisplayValue("수능특강 독서");
    first.unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));

    api.fetchGoalWorkbooks.mockResolvedValue({
      kind: "success",
      workbooks: [],
    });
    renderEfforts();
    expect(screen.queryByDisplayValue("수능특강 독서")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(api.fetchGoalWorkbooks).toHaveBeenCalledTimes(2),
    );
  });
});

describe("Efforts: react-query 캐시", () => {
  it("문제집, 노출 과목, 연결 과제 조회를 계정별 쿼리 키로 보관한다", async () => {
    api.fetchGoalTimer.mockResolvedValue({
      kind: "success",
      summary: { visibleSubjects: ["korean"] },
    });
    renderEfforts();
    await screen.findByDisplayValue("수능특강 독서");
    await waitFor(() =>
      expect(
        queryClient.getQueryData(["goal", "timer-subjects", "student-1"]),
      ).toEqual(["korean"]),
    );
    expect(
      queryClient.getQueryData(["goal", "workbooks", "student-1"]),
    ).toEqual([KOREAN_BOOK]);
    await waitFor(() =>
      expect(
        queryClient.getQueryData(["goal", "connected-tasks", "student-1"]),
      ).toEqual([]),
    );
  });
});
