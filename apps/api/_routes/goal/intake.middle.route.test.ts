// /api/goal/intake 중학생 경로. 컷 ideal 2.0, min 3.0, 모의고사 없음, 기준일 2026-12-23.
// 고1~고3 결과는 중학생 지원 전의 값으로 고정해 둔다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const repo = vi.hoisted(() => ({
  openGoalSession: vi.fn(),
  fetchStudentRow: vi.fn(),
  fetchTargetCuts: vi.fn(),
  getStudentTimeZone: vi.fn(),
  upsertStudentRow: vi.fn(),
  appendProbabilityLog: vi.fn(),
  saveGoalDirectionReport: vi.fn(),
  fetchStudentStateRow: vi.fn(),
  fetchProfileName: vi.fn(),
}));
vi.mock("#api/_lib/goal/repo.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...repo,
}));
vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({ userId: "u1", user: { id: "u1" }, token: "t" }),
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({}),
}));

import { callGoal } from "#api/_lib/goal/route.testkit.js";

const day = {
  wake: 6,
  sleep: 24,
  hasSchool: true,
  schoolStart: 8.5,
  schoolEnd: 16.5,
  academies: [],
};
const validBody = () => ({
  schoolType: "general",
  grade: "g3",
  upperUniversity: { university: "서울대", department: "경영학과" },
  lowerUniversity: { university: "연세대", department: "경영학과" },
  naesin: { lastExam: "", overall: "", priorNaesinGrade: "3", exams: {} },
  mockExam: { lastRound: "", track: "", rounds: {} },
  studyHours: { mon: 2, tue: 2, wed: 2, thu: 2, fri: 2, sat: 4, sun: 4 },
  weekSchedule: {
    mon: day,
    tue: day,
    wed: day,
    thu: day,
    fri: day,
    sat: { ...day, hasSchool: false },
    sun: { ...day, hasSchool: false },
  },
});
const call = (body: unknown) => callGoal("intake", { method: "POST", body });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const fn of Object.values(repo)) fn.mockReset();
  repo.openGoalSession.mockResolvedValue({
    allowed: true,
    supabaseAdmin: {},
    profileId: "p1",
  });
  repo.fetchStudentRow.mockResolvedValue(null);
  repo.fetchTargetCuts.mockResolvedValue({
    cuts: { idealNaesin: 2, idealJungsi: 90, minNaesin: 3, minJungsi: 80 },
    missing: [],
  });
  repo.getStudentTimeZone.mockResolvedValue("UTC");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-23T00:00:00Z"));
  repo.upsertStudentRow.mockImplementation(async (_a, row) => row);
  repo.fetchStudentStateRow.mockResolvedValue(null);
  repo.fetchProfileName.mockResolvedValue("학생");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const RESULT_KEYS = [
  "school_type",
  "grade",
  "current_score",
  "converted_grade",
  "remain_naesin",
  "remain_mogo",
  "base_ideal_susi",
  "base_min_susi",
  "rate_ideal_susi",
  "rate_min_susi",
] as const;

/** 온보딩을 한 번 보내고 저장하려던 행을 돌려준다. */
async function saveRow(patch: Record<string, unknown>) {
  repo.upsertStudentRow.mockClear();
  const response = await call({ ...validBody(), ...patch });
  expect(response.status).toBe(200);
  return repo.upsertStudentRow.mock.calls[0]?.[1] as Record<string, unknown>;
}

const pick = (row: Record<string, unknown>) =>
  Object.fromEntries(RESULT_KEYS.map((key) => [key, row[key]]));

const none = (value: string) => ({
  lastExam: "",
  overall: "",
  priorNaesinGrade: value,
  exams: {},
});

describe("고1~고3 결과는 그대로다", () => {
  test.each([
    ["고1 내신 없음", "general", "g1", none("87")],
    ["고2 내신 없음", "general", "g2", none("3")],
    ["고3 내신 없음", "special", "g3", none("3")],
    [
      "고1 1학기 중간",
      "general",
      "g1",
      { lastExam: "g1_s1mid", overall: "2", exams: {} },
    ],
    [
      "고2 1학기 기말",
      "special",
      "g2",
      { lastExam: "g2_s1final", overall: "2.5", exams: {} },
    ],
    [
      "고3 1학기 중간",
      "general",
      "g3",
      { lastExam: "g3_s1mid", overall: "3", exams: {} },
    ],
  ])("%s", async (_name, schoolType, grade, naesin) => {
    expect(
      pick(await saveRow({ schoolType, grade, naesin })),
    ).toMatchSnapshot();
  });
});
