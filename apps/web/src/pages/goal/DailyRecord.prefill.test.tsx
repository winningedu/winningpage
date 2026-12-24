import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DailyRecord from "@/pages/goal/DailyRecord";

vi.mock("@/hooks/useStudentTimeZone", () => ({
  useStudentTimeZone: () => "Asia/Seoul",
}));
vi.mock("@/config/site", () => ({
  site: { features: { goalZeroHourRecord: false } },
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student-1" }),
}));

const api = vi.hoisted(() => ({
  fetchGoalTimer: vi.fn(),
  fetchTodayGoalRecord: vi.fn(),
  generateGoalAdvice: vi.fn(),
  submitDailyRecord: vi.fn(),
}));
vi.mock("@/lib/goalApi", () => api);

function recordResult(memo: string) {
  return {
    kind: "success",
    cooldown: null,
    summary: null,
    tomorrowTargets: { idealHours: 0, minHours: 0 },
    record: {
      studyHours: 0,
      bodyCondition: "normal",
      tasks: ["개념 학습"],
      reasons: [],
      memo,
    },
  };
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  for (const fn of Object.values(api)) fn.mockReset();
  api.fetchGoalTimer.mockResolvedValue({ kind: "error" });
});

describe("DailyRecord 폼 프리필", () => {
  it("오늘 기록이 처음 도착하면 폼을 채우고, 이후 재조회는 편집 중인 값을 덮지 않는다", async () => {
    api.fetchTodayGoalRecord.mockResolvedValue(recordResult("서버 메모"));
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <DailyRecord />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const memo = await screen.findByDisplayValue("서버 메모");
    fireEvent.change(memo, { target: { value: "내가 고친 메모" } });

    api.fetchTodayGoalRecord.mockResolvedValue(recordResult("다른 서버 메모"));
    await act(async () => {
      await client.invalidateQueries();
    });
    await vi.waitFor(() =>
      expect(api.fetchTodayGoalRecord.mock.calls.length).toBeGreaterThan(1),
    );

    expect(screen.getByDisplayValue("내가 고친 메모")).toBeInTheDocument();
    expect(
      screen.queryByDisplayValue("다른 서버 메모"),
    ).not.toBeInTheDocument();
  });

  it("처음 조회가 실패 종류면 폼을 비워 두고 오류를 한 번 기록한다", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    api.fetchTodayGoalRecord.mockResolvedValue({ kind: "error" });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <DailyRecord />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await vi.waitFor(() =>
      expect(errorSpy).toHaveBeenCalledWith(
        "[DailyRecord] 오늘 기록 조회 실패:",
        "error",
      ),
    );
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});
