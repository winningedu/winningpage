// @vitest-environment jsdom
// 로컬 세션이 없으면 goalApi 의 모든 호출이 요청을 보내지 않고 no-session 으로 접히는지 고정한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addGoalGrade,
  createGoalSchedule,
  deleteGoalGrade,
  deleteGoalSchedule,
  fetchGoalAdvice,
  fetchGoalGrades,
  fetchGoalPlanTasks,
  fetchGoalRanking,
  fetchGoalReport,
  fetchGoalSchedules,
  fetchGoalStudent,
  fetchGoalTimer,
  fetchGoalWorkbooks,
  fetchTodayGoalRecord,
  generateGoalAdvice,
  submitDailyRecord,
  submitGoalIntake,
  submitGoalIntakeUpdate,
  updateGoalGrade,
} from "@/lib/goalApi";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));

const fetchMock = vi.hoisted(() => vi.fn());

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const calls: Array<[string, () => Promise<unknown>]> = [
  ["fetchGoalStudent", () => fetchGoalStudent()],
  ["submitGoalIntake", () => submitGoalIntake({})],
  ["submitGoalIntakeUpdate", () => submitGoalIntakeUpdate({} as never)],
  ["fetchTodayGoalRecord", () => fetchTodayGoalRecord()],
  ["submitDailyRecord", () => submitDailyRecord({} as never)],
  ["fetchGoalWorkbooks", () => fetchGoalWorkbooks()],
  ["fetchGoalSchedules", () => fetchGoalSchedules()],
  ["createGoalSchedule", () => createGoalSchedule({} as never)],
  ["deleteGoalSchedule", () => deleteGoalSchedule({ id: 1 })],
  ["fetchGoalPlanTasks", () => fetchGoalPlanTasks({} as never)],
  ["fetchGoalRanking", () => fetchGoalRanking()],
  ["fetchGoalGrades", () => fetchGoalGrades()],
  ["addGoalGrade", () => addGoalGrade("naesin" as never, {} as never)],
  [
    "updateGoalGrade",
    () => updateGoalGrade("naesin" as never, "1-1", {} as never),
  ],
  ["deleteGoalGrade", () => deleteGoalGrade("naesin" as never, "1-1")],
  ["fetchGoalTimer", () => fetchGoalTimer()],
  ["fetchGoalReport", () => fetchGoalReport("weekly")],
  ["fetchGoalAdvice", () => fetchGoalAdvice()],
  ["generateGoalAdvice", () => generateGoalAdvice("daily")],
];

describe("goalApi 로컬 세션 없음", () => {
  it.each(calls)("%s 는 요청 없이 no-session 이다", async (_name, call) => {
    expect(await call()).toEqual({ kind: "no-session" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
