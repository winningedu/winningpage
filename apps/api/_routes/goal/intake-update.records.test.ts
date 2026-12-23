// POST /api/goal/intake-update 핸들러 회귀 테스트 — 성적관리(grades.ts)가 naesin_scores/
// mock_exam_scores 안 최상위 `records` 배열에 쌓은 회차를, 내 정보 수정이 컬럼을 새 객체로
// 다시 쓰면서 지우지 않는지 고정한다. DB I/O(repo.js)와 확률 계산(intake.js)은 mock하고,
// updateStudentRow에 실제로 넘어간 행만 본다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callGoal } from "#api/_lib/goal/route.testkit.js";

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({ userId: "u1", user: { id: "u1" }, token: "t" }),
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({}),
}));

const updateStudentRowMock = vi.fn();
const fetchStudentRowMock = vi.fn();

vi.mock("#api/_lib/goal/repo.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("#api/_lib/goal/repo.js")>();
  return {
    ...actual,
    openGoalSession: vi.fn().mockResolvedValue({
      allowed: true,
      supabaseAdmin: {},
      profileId: "profile-1",
    }),
    narrowGoalSession: (session: unknown) => session,
    fetchStudentRow: (...args: unknown[]) => fetchStudentRowMock(...args),
    updateStudentRow: (...args: unknown[]) => updateStudentRowMock(...args),
    appendProbabilityLog: vi.fn().mockResolvedValue(undefined),
    fetchStudentStateRow: vi.fn().mockResolvedValue(null),
    fetchProfileName: vi.fn().mockResolvedValue(null),
    buildStudentPayload: vi.fn().mockReturnValue({}),
  };
});

vi.mock("#api/_routes/goal/intake.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("#api/_routes/goal/intake.js")>();
  return {
    ...actual,
    computeEngineDerivedFields: vi.fn().mockResolvedValue({
      cuts: {},
      missing: [],
      hasSusiCuts: true,
      hasJungsiCuts: true,
      state: { rates: {} },
      baseProbsForStorage: {},
    }),
    regenerateDirectionReports: vi.fn().mockResolvedValue(undefined),
  };
});

const rounds = [
  { id: "r1", date: "2026-03-01", subjects: { 국어: 2 } },
  { id: "r2", date: "2026-06-01", subjects: { 국어: 1 } },
];

function studentRow(overrides: Record<string, unknown> = {}) {
  return {
    onboarded_at: "2026-09-01T00:00:00Z",
    grade: "고3",
    naesin_scores: { lastExam: "g3_s1mid", overall: 3, records: rounds },
    mock_exam_scores: { lastRound: "", track: "", rounds: {}, records: rounds },
    ...overrides,
  };
}

const naesinBody = {
  section: "naesin",
  naesin: {
    lastExam: "g3_s1mid",
    overall: "2",
    priorNaesinGrade: "",
    exams: {},
  },
};
const mockBody = {
  section: "mock",
  mockExam: { lastRound: "", track: "", rounds: {} },
};

async function callRoute(body: unknown) {
  const { status, body: resBody } = await callGoal("intake-update", {
    method: "POST",
    body,
  });
  return { status, body: resBody as Record<string, unknown> };
}

function savedUpdate(): Record<string, unknown> {
  expect(updateStudentRowMock).toHaveBeenCalledTimes(1);
  return updateStudentRowMock.mock.calls[0]?.[2];
}

describe("intake-update records 보존", () => {
  beforeEach(() => {
    updateStudentRowMock.mockReset().mockResolvedValue({});
    fetchStudentRowMock.mockReset().mockResolvedValue(studentRow());
  });

  it("내신을 고쳐도 기존 naesin_scores.records를 같은 내용·순서로 유지한다", async () => {
    const res = await callRoute(naesinBody);

    expect(res.status).toBe(200);
    const update = savedUpdate();
    expect(update.naesin_scores).toMatchObject({ overall: 2, records: rounds });
    expect((update.naesin_scores as { records: unknown }).records).toEqual(
      rounds,
    );
  });

  it("모의고사를 고쳐도 기존 mock_exam_scores.records를 같은 내용·순서로 유지한다", async () => {
    const res = await callRoute(mockBody);

    expect(res.status).toBe(200);
    const update = savedUpdate();
    expect(update.mock_exam_scores).toEqual({
      lastRound: "",
      track: "",
      rounds: {},
      records: rounds,
    });
  });

  it("기존 컬럼에 records가 없으면 새 객체에도 records 키를 만들지 않는다", async () => {
    fetchStudentRowMock.mockResolvedValue(
      studentRow({
        naesin_scores: { lastExam: "g3_s1mid", overall: 3 },
        mock_exam_scores: null,
      }),
    );

    await callRoute(naesinBody);
    expect(savedUpdate().naesin_scores).not.toHaveProperty("records");

    updateStudentRowMock.mockClear();
    await callRoute(mockBody);
    expect(savedUpdate().mock_exam_scores).not.toHaveProperty("records");
  });

  it("records가 배열이 아니면 옮기지 않는다", async () => {
    fetchStudentRowMock.mockResolvedValue(
      studentRow({
        naesin_scores: { records: { id: "r1" } },
        mock_exam_scores: { records: "r1" },
      }),
    );

    await callRoute(naesinBody);
    expect(savedUpdate().naesin_scores).not.toHaveProperty("records");

    updateStudentRowMock.mockClear();
    await callRoute(mockBody);
    expect(savedUpdate().mock_exam_scores).not.toHaveProperty("records");
  });

  it("내신만 고치면 mock_exam_scores를 쓰지 않고, 모의고사만 고치면 naesin_scores를 쓰지 않는다", async () => {
    await callRoute(naesinBody);
    expect(savedUpdate()).not.toHaveProperty("mock_exam_scores");

    updateStudentRowMock.mockClear();
    await callRoute(mockBody);
    expect(savedUpdate()).not.toHaveProperty("naesin_scores");
  });

  it("target 구간은 두 컬럼 모두 쓰지 않는다", async () => {
    const res = await callRoute({
      section: "target",
      upperUniversity: { university: "서울대", department: "경영학과" },
      lowerUniversity: { university: "연세대", department: "경영학과" },
    });

    expect(res.status).toBe(200);
    const update = savedUpdate();
    expect(update).not.toHaveProperty("naesin_scores");
    expect(update).not.toHaveProperty("mock_exam_scores");
  });
});
