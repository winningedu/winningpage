// /api/goal/grades: Hono 라우트를 루트 앱으로 부른다. 요청 형식은 zod 계약(packages/shared/goal/grades.ts)이 막고, 점수 범위와 회차 이름 규칙, 온보딩 상태는 핸들러가 지킨다.

import {
  gradeDeleteResponse,
  gradesListResponse,
  gradeWriteResponse,
} from "@winning/shared/goal/grades.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const repo = vi.hoisted(() => ({
  openGoalSession: vi.fn(),
  fetchStudentRow: vi.fn(),
  updateStudentGrades: vi.fn(),
  saveGoalDirectionReport: vi.fn(),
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

// 루트 앱 import 는 무거워(단독 3초대) 첫 테스트가 5초 제한을 먹는다. 수집 단계에서 미리 불러 둔다.
await import("#api/_routes/app.js");

const naesinEntry = {
  term: "고2 1학기 중간",
  enteredAt: "2026-05-01",
  subjects: {
    korean: 2,
    math: 3,
    english: 1,
    social_history: 2,
    science: 2,
    second_language: 2,
  },
};
const saved = {
  term: "고1 2학기",
  enteredAt: "2025-12-01",
  subjects: { korean: 2 },
  value: 2,
  none: false,
  recordedAt: "2025-12-02T00:00:00.000Z",
};
const call = (method: string, body?: unknown) =>
  callGoal("grades", { method, body });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const fn of Object.values(repo)) fn.mockReset();
  repo.openGoalSession.mockResolvedValue({
    allowed: true,
    supabaseAdmin: {},
    profileId: "p1",
  });
  repo.fetchStudentRow.mockResolvedValue({
    grade: "고2",
    naesin_scores: { records: [saved] },
    mock_exam_scores: {},
  });
});
afterEach(() => vi.restoreAllMocks());

describe("요청 형식", () => {
  test.each([
    ["POST 유형이 목록에 없다", "POST", { type: "x", entry: naesinEntry }],
    ["POST 에 entry 가 없다", "POST", { type: "naesin" }],
    [
      "POST subjects 가 객체가 아니다",
      "POST",
      { type: "naesin", entry: { ...naesinEntry, subjects: 3 } },
    ],
    [
      "POST 회차가 문자열이 아니다",
      "POST",
      { type: "naesin", entry: { ...naesinEntry, term: 3 } },
    ],
    ["PUT 에 term 이 없다", "PUT", { type: "naesin", entry: naesinEntry }],
    ["DELETE 에 type 이 없다", "DELETE", { term: "a" }],
  ])("%s 면 400 VALIDATION_FAILED 와 errors 다", async (_n, method, body) => {
    const r = await call(method, body);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect((r.body as { errors: unknown[] }).errors.length).toBeGreaterThan(0);
    expect(repo.updateStudentGrades).not.toHaveBeenCalled();
  });
});

describe("도메인 규칙은 예전 코드와 문구를 지킨다", () => {
  test("내신 점수가 1~9 를 벗어나면 400 과 예전 문구다", async () => {
    const r = await call("POST", {
      type: "naesin",
      entry: {
        ...naesinEntry,
        subjects: { ...naesinEntry.subjects, math: 10 },
      },
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      detail: "과목별 점수는 1~9 등급 사이여야 합니다.",
    });
  });

  test("예약된 회차 이름은 400 이다", async () => {
    const r = await call("POST", {
      type: "naesin",
      entry: { ...naesinEntry, term: "s1mid" },
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ detail: "사용할 수 없는 회차 이름입니다." });
  });

  test("온보딩 전이면 404 NOT_ONBOARDED 와 reason 이다", async () => {
    repo.fetchStudentRow.mockResolvedValue(null);
    const r = await call("POST", { type: "naesin", entry: naesinEntry });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({
      code: "NOT_ONBOARDED",
      reason: "not_onboarded",
      detail: "온보딩을 먼저 완료해 주세요.",
    });
  });

  test("PUT 에서 없는 회차는 404 RECORD_NOT_FOUND 다", async () => {
    const r = await call("PUT", {
      type: "naesin",
      term: "없는 회차",
      entry: naesinEntry,
    });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({
      code: "RECORD_NOT_FOUND",
      reason: "record_not_found",
    });
  });

  test("PUT 에서 다른 회차 이름과 겹치면 400 이다", async () => {
    repo.fetchStudentRow.mockResolvedValue({
      naesin_scores: { records: [saved, { ...saved, term: naesinEntry.term }] },
    });
    const r = await call("PUT", {
      type: "naesin",
      term: saved.term,
      entry: naesinEntry,
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ detail: "이미 사용 중인 회차 이름입니다." });
  });

  test("DELETE 에서 없는 회차는 404 RECORD_NOT_FOUND 다", async () => {
    const r = await call("DELETE", { type: "naesin", term: "없음" });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "RECORD_NOT_FOUND" });
  });
});

describe("동작", () => {
  test("GET 은 회차 목록을 계약으로 준다", async () => {
    const r = await call("GET");
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    expect(gradesListResponse.parse(r.body)).toMatchObject({
      onboarded: true,
      naesinRecords: [{ term: "고1 2학기" }],
      mockRecords: [],
    });
  });

  test("GET 온보딩 전이면 onboarded false 다", async () => {
    repo.fetchStudentRow.mockResolvedValue(null);
    const r = await call("GET");
    expect(gradesListResponse.parse(r.body)).toEqual({ onboarded: false });
  });

  test("GET 이용권이 없으면 200 allowed false 다", async () => {
    repo.openGoalSession.mockResolvedValue({ allowed: false });
    const r = await call("GET");
    expect(gradesListResponse.parse(r.body)).toEqual({ allowed: false });
  });

  test("POST 는 회차를 저장하고 record 와 records 를 준다", async () => {
    const r = await call("POST", { type: "naesin", entry: naesinEntry });
    expect(r.status).toBe(200);
    const parsed = gradeWriteResponse.parse(r.body);
    expect(parsed.record.term).toBe(naesinEntry.term);
    expect(parsed.records).toHaveLength(2);
    expect(repo.updateStudentGrades).toHaveBeenCalledTimes(1);
    expect(repo.saveGoalDirectionReport).toHaveBeenCalledTimes(1);
  });

  test("PUT 은 회차를 바꾸고 records 를 준다", async () => {
    const r = await call("PUT", {
      type: "naesin",
      term: saved.term,
      entry: naesinEntry,
    });
    expect(r.status).toBe(200);
    expect(gradeWriteResponse.parse(r.body).record.term).toBe(naesinEntry.term);
  });

  test("DELETE 는 남은 records 를 준다", async () => {
    const r = await call("DELETE", { type: "naesin", term: saved.term });
    expect(r.status).toBe(200);
    expect(gradeDeleteResponse.parse(r.body)).toEqual({ records: [] });
  });
});

const middleEntry = {
  term: "중2 1학기 중간",
  enteredAt: "2026-05-01",
  subjects: {
    korean: 80,
    math: 90.5,
    english: 70,
    social_history: 80,
    science: 80,
    history: "80",
  },
};
const middleRow = (grade = "중2") => ({
  school_type: "중학교",
  grade,
  naesin_scores: {},
  mock_exam_scores: {},
});
const post = (subjects: Record<string, unknown>) =>
  call("POST", { type: "naesin", entry: { ...middleEntry, subjects } });

describe("중학생 내신은 과목별 원점수다", () => {
  beforeEach(() => repo.fetchStudentRow.mockResolvedValue(middleRow()));

  test("여섯 과목 원점수를 저장하고 평균을 소수 첫째 자리로 낸다", async () => {
    const r = await post(middleEntry.subjects);
    expect(r.status).toBe(200);
    expect(gradeWriteResponse.parse(r.body).record).toMatchObject({
      subjects: {
        korean: 80,
        math: 90.5,
        english: 70,
        social_history: 80,
        science: 80,
        history: 80,
      },
      value: 80.1,
      unit: "raw",
    });
  });

  test("학교급이 비어도 저장된 학년이 중학생이면 원점수다", async () => {
    repo.fetchStudentRow.mockResolvedValue({
      ...middleRow("중1"),
      school_type: null,
    });
    const r = await post(middleEntry.subjects);
    expect(r.status).toBe(200);
  });

  test.each([
    ["100 을 넘는다", { math: 100.1 }],
    ["0 보다 작다", { math: -1 }],
    ["소수 둘째 자리다", { math: 80.25 }],
    ["빈 칸이다", { math: "" }],
    ["역사가 없다", { history: undefined }],
  ])("원점수가 %s 면 400 이다", async (_n, patch) => {
    const r = await post({ ...middleEntry.subjects, ...patch });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      detail: "과목별 점수는 0~100 사이, 소수 첫째 자리까지 입력해 주세요.",
    });
    expect(repo.updateStudentGrades).not.toHaveBeenCalled();
  });

  test("수정도 원점수를 받는다", async () => {
    repo.fetchStudentRow.mockResolvedValue({
      ...middleRow(),
      naesin_scores: { records: [{ ...saved, unit: "raw" }] },
    });
    const r = await call("PUT", {
      type: "naesin",
      term: saved.term,
      entry: middleEntry,
    });
    expect(r.status).toBe(200);
    expect(gradeWriteResponse.parse(r.body).record.unit).toBe("raw");
  });
});

describe("기록의 단위", () => {
  test("고등학생 내신 기록은 등급 단위다", async () => {
    const r = await call("POST", { type: "naesin", entry: naesinEntry });
    expect(gradeWriteResponse.parse(r.body).record.unit).toBe("grade");
  });

  test("단위가 없는 예전 기록도 계약을 통과한다", async () => {
    const r = await call("GET");
    const parsed = gradesListResponse.parse(r.body);
    expect(parsed).toMatchObject({ naesinRecords: [{ term: saved.term }] });
  });
});

describe("수정의 단위는 고치는 기록을 따른다", () => {
  const rawRecord = { ...saved, term: "중3 2학기", unit: "raw" };
  const put = (term: string, entry: unknown) =>
    call("PUT", { type: "naesin", term, entry });
  const stored = (row: object, record: object) =>
    repo.fetchStudentRow.mockResolvedValue({
      ...row,
      naesin_scores: { records: [record] },
      mock_exam_scores: {},
    });

  test("고1 이 중3 원점수 기록을 고치면 원점수로 저장한다", async () => {
    stored({ school_type: "일반고", grade: "고1" }, rawRecord);
    const r = await put(rawRecord.term, middleEntry);
    expect(r.status).toBe(200);
    expect(gradeWriteResponse.parse(r.body).record).toMatchObject({
      value: 80.1,
      unit: "raw",
    });
  });

  test("고1 이 원점수 기록을 고칠 때도 100 을 넘으면 400 이다", async () => {
    stored({ school_type: "일반고", grade: "고1" }, rawRecord);
    const r = await put(rawRecord.term, {
      ...middleEntry,
      subjects: { ...middleEntry.subjects, math: 100.1 },
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      detail: "과목별 점수는 0~100 사이, 소수 첫째 자리까지 입력해 주세요.",
    });
    expect(repo.updateStudentGrades).not.toHaveBeenCalled();
  });

  test.each([
    ["단위가 없는", saved],
    ["등급 단위", { ...saved, unit: "grade" }],
  ])("중학생이 %s 기록을 고치면 등급 규칙이다", async (_n, record) => {
    stored(middleRow(), record);
    const ok = await put(saved.term, naesinEntry);
    expect(ok.status).toBe(200);
    expect(gradeWriteResponse.parse(ok.body).record.unit).toBe("grade");
    const raw = await put(saved.term, middleEntry);
    expect(raw.status).toBe(400);
    expect(raw.body).toMatchObject({
      detail: "과목별 점수는 1~9 등급 사이여야 합니다.",
    });
  });

  test("고1 이 같은 이름으로 새로 넣으면 저장된 학년을 따라 등급이다", async () => {
    stored({ school_type: "일반고", grade: "고1" }, rawRecord);
    const r = await call("POST", {
      type: "naesin",
      entry: { ...naesinEntry, term: rawRecord.term },
    });
    expect(r.status).toBe(200);
    expect(gradeWriteResponse.parse(r.body).record.unit).toBe("grade");
  });
});

describe("중학생 모의고사 성적", () => {
  const mockEntry = {
    term: "중2 3월",
    examDate: "2026-03-05",
    subjects: { korean: 80, math: 80, english: 80, tam1: 80, tam2: 80 },
  };

  test.each([
    ["POST", { type: "mock", entry: mockEntry }],
    ["PUT", { type: "mock", term: "중2 3월", entry: mockEntry }],
  ])("%s 는 400 으로 거절하고 저장하지 않는다", async (method, body) => {
    repo.fetchStudentRow.mockResolvedValue({
      ...middleRow(),
      mock_exam_scores: { records: [{ ...saved, term: "중2 3월" }] },
    });
    const r = await call(method, body);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      detail: "중학생은 모의고사 성적을 추가할 수 없어요.",
    });
    expect(repo.updateStudentGrades).not.toHaveBeenCalled();
    expect(repo.saveGoalDirectionReport).not.toHaveBeenCalled();
  });
});

describe("성적 추가와 합격 확률", () => {
  test.each([
    ["고등학생", { grade: "고2" }, naesinEntry],
    ["중학생", middleRow(), middleEntry],
  ])("%s 성적을 추가해도 성적 칸만 저장한다", async (_n, row, entry) => {
    repo.fetchStudentRow.mockResolvedValue(row);
    const r = await call("POST", { type: "naesin", entry });
    expect(r.status).toBe(200);
    expect(repo.updateStudentGrades).toHaveBeenCalledExactlyOnceWith({}, "p1", {
      naesin_scores: { records: expect.any(Array) },
      mock_exam_scores: undefined,
    });
  });
});
