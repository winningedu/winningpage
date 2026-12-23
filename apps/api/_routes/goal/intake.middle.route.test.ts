// /api/goal/intake 중학생 경로. 컷 ideal 2.0, min 3.0, 모의고사 없음, 기준일 2026-12-23(기대값 표는 2026-12-24).
// 고1~고3 결과는 중학생 지원 전의 값으로 고정해 둔다.

import { fiveScaleToNine } from "@winning/core/diagnosis/gradeScale.js";
import { middleScoreToFive } from "@winning/core/goal/calc/middleScoreToFive.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const repo = vi.hoisted(() => ({
  openGoalSession: vi.fn(),
  fetchStudentRow: vi.fn(),
  fetchTargetCuts: vi.fn(),
  getStudentTimeZone: vi.fn(),
  upsertStudentRow: vi.fn(),
  updateStudentRow: vi.fn(),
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
import { computeEngineDerivedFields } from "#api/_routes/goal/intake.js";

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
  repo.updateStudentRow.mockImplementation(async (_a, _id, patch) => patch);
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

const middle = (score: number, grade = "m2") => ({
  schoolType: "middle",
  grade,
  naesin: none(String(score)),
});

describe("중학생 온보딩", () => {
  test.each(["m1", "m2", "m3"])("%s 는 저장에 성공한다", async (grade) => {
    const row = await saveRow(middle(80, grade));
    expect(row).toMatchObject({
      school_type: "중학교",
      grade: `중${grade[1]}`,
      naesin_scores: { priorNaesinGrade: 80 },
    });
  });

  // 원본과 같이 실제 학교급과 학년을 엔진에 넣어 학년 가산(중1 0.5, 중2 0.3, 중3 0.1)이 붙고
  // 남은 시험은 0 이다. 확률 기댓값은 컷 ideal 2.0, min 3.0, 기준일 2026-12-24.
  test.each([
    [95, 2.72, 33.7, 78.6],
    [80, 5.08, 10, 11.4],
  ])(
    "중2 %i점은 등급 %f, 수시 %f / %f 이다",
    async (score, grade, ideal, min) => {
      vi.setSystemTime(new Date("2026-12-24T00:00:00Z"));
      expect(await saveRow(middle(score))).toMatchObject({
        converted_grade: grade,
        base_ideal_susi: ideal,
        base_min_susi: min,
      });
    },
  );

  test.each([
    ["m1", 5.28],
    ["m2", 5.08],
    ["m3", 4.88],
  ])("%s 80점의 환산 등급은 %f 이다", async (grade, converted) => {
    expect(await saveRow(middle(80, grade))).toMatchObject({
      converted_grade: converted,
    });
  });

  test("남은 내신과 모의고사는 0 이다", async () => {
    const row = await saveRow(middle(80, "m1"));
    expect(row).toMatchObject({ remain_naesin: 0, remain_mogo: 0 });
  });

  test("원점수 0 과 100 을 받는다", async () => {
    expect(await saveRow(middle(0))).toMatchObject({ converted_grade: 9 });
    await saveRow(middle(100));
  });

  async function allScores() {
    const rows = [];
    for (let score = 0; score <= 100; score += 1) {
      rows.push(await saveRow(middle(score)));
    }
    return rows;
  }

  test("점수가 높아져도 환산 등급은 나빠지지 않는다", async () => {
    const rows = await allScores();
    for (let score = 1; score <= 100; score += 1) {
      expect(rows[score]?.converted_grade).toBeLessThanOrEqual(
        rows[score - 1]?.converted_grade as number,
      );
    }
  }, 30_000);

  test("60점 미만의 이상 수시 확률은 80점보다 높지 않다", async () => {
    const low = await saveRow(middle(59));
    const high = await saveRow(middle(80));
    expect(low.base_ideal_susi).toBeLessThanOrEqual(
      high.base_ideal_susi as number,
    );
  });

  // calcNaesinProb(동결)은 등급이 컷 이내로 들어오는 순간 시간 할인 계수가 1.0 에서 0.55 로
  // 바뀌어 확률이 내려간다. 고1~고3 도 같다. 그 두 지점 말고는 내려가지 않는지 확인한다.
  test("수시 확률이 내려가는 곳은 컷을 넘는 점수뿐이다", async () => {
    const rows = await allScores();
    const drops: string[] = [];
    for (let score = 1; score <= 100; score += 1) {
      for (const key of ["base_ideal_susi", "base_min_susi"]) {
        if ((rows[score]?.[key] as number) < (rows[score - 1]?.[key] as number))
          drops.push(`${score} ${key}`);
      }
    }
    expect(drops).toEqual([]);
  }, 30_000);

  test("내 정보 수정이 부르는 계산 경로도 실제 학교급과 학년을 쓴다", async () => {
    const { state, schoolCutType } = await computeEngineDerivedFields(
      {} as never,
      {
        schoolType: "중학교",
        gradeLabel: "중2",
        naesinAllNone: true,
        currentScore: 4.78,
        currentMogo: 0,
        lastNaesinExam: "",
        lastMogoExam: "",
        remainNaesin: 10,
        remainMogo: 14,
        weeklySchedule: {},
        ideal: { university: "서울대", department: "경영학과" },
        min: { university: "연세대", department: "경영학과" },
        now: new Date(),
      },
    );
    expect(schoolCutType).toBe("normal");
    expect(state).toMatchObject({
      convertedGrade: 5.08,
      remainNaesin: 0,
      remainMogo: 0,
    });
  });
});

describe("중학생 입력 거절", () => {
  test.each([
    ["중학교인데 고1", { ...middle(80), grade: "g1" }],
    ["일반고인데 중2", { ...middle(80), schoolType: "general" }],
    ["원점수가 101", middle(101)],
    ["원점수가 -1", middle(-1)],
    ["원점수가 없다", { ...middle(80), naesin: none("") }],
    [
      "고교 내신 시험을 골랐다",
      {
        ...middle(80),
        naesin: { lastExam: "g1_s1mid", overall: "2", exams: {} },
      },
    ],
    [
      "모의고사를 골랐다",
      {
        ...middle(80),
        mockExam: { lastRound: "g1_mar", track: "과탐", rounds: {} },
      },
    ],
  ])("%s 면 400 이다", async (_name, patch) => {
    const r = await call({ ...validBody(), ...patch });
    expect(r.status).toBe(400);
    expect(repo.upsertStudentRow).not.toHaveBeenCalled();
  });
});

describe("내 정보 수정", () => {
  const stored = async () => ({
    ...(await saveRow(middle(70))),
    onboarded_at: "2026-12-23T00:00:00Z",
  });
  const update = (body: unknown) =>
    callGoal("intake-update", { method: "POST", body });

  test("중학생이 원점수를 고치면 환산 등급이 바뀐다", async () => {
    repo.fetchStudentRow.mockResolvedValue(await stored());
    const r = await update({ section: "naesin", naesin: none("80") });
    expect(r.status).toBe(200);
    expect(repo.updateStudentRow.mock.calls[0]?.[2]).toMatchObject({
      converted_grade: 5.08,
      remain_naesin: 0,
    });
  });

  // 저장된 current_score 는 소수 한 자리라 그것으로 되돌리면 5.08 이 5.1 이 된다.
  test("중학생의 목표만 고쳐도 환산 등급이 그대로다", async () => {
    repo.fetchStudentRow.mockResolvedValue(await stored());
    const university = { university: "고려대", department: "경영학과" };
    const r = await update({
      section: "target",
      upperUniversity: university,
      lowerUniversity: university,
    });
    expect(r.status).toBe(200);
    expect(repo.updateStudentRow.mock.calls[0]?.[2]).toMatchObject({
      converted_grade: Number(
        (fiveScaleToNine(middleScoreToFive(70)) + 0.3).toFixed(2),
      ),
      remain_naesin: 0,
    });
  });

  test("중학생은 고교 내신 시험으로 고칠 수 없다", async () => {
    repo.fetchStudentRow.mockResolvedValue(await stored());
    const r = await update({
      section: "naesin",
      naesin: { lastExam: "g1_s1mid", overall: "2", exams: {} },
    });
    expect(r.status).toBe(400);
  });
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
