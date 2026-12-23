// POST /api/goal/advice: 요청 형식은 zod 계약(packages/shared/goal/advice.ts)이 막고, 캐시와 생성 경로는 repo 를 가짜로 바꿔 본다. Gemini 는 실패시켜 규칙 폴백으로 돌린다.

import { advicePostResponse } from "@winning/shared/goal/advice.js";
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

const fetchAdviceCacheMock = vi.fn();
const upsertAdviceCacheMock = vi.fn().mockResolvedValue(undefined);
const callTextMock = vi.fn();
const activeRow = { onboarded_at: "2026-08-01T00:00:00Z", status: "active" };
const fetchStudentRowMock = vi.fn();

vi.mock("#api/_lib/goal/repo.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/goal/repo.js")>()),
  openGoalSession: async () => ({
    allowed: true,
    supabaseAdmin: {},
    profileId: "profile-1",
  }),
  narrowGoalSession: (session: unknown) => session,
  getStudentTimeZone: async () => "Asia/Seoul",
  fetchStudentRow: () => fetchStudentRowMock(),
  fetchAdviceCache: (...args: unknown[]) => fetchAdviceCacheMock(...args),
  upsertAdviceCache: (...args: unknown[]) => upsertAdviceCacheMock(...args),
  fetchStudentStateRow: async () => null,
  fetchSubjectTargets: async () => [],
  fetchRecordsInRange: async () => [],
  fetchTodayRecord: async () => null,
}));
vi.mock("#api/_lib/ai/gemini.js", () => ({
  callText: (...args: unknown[]) => callTextMock(...args),
}));
vi.mock("#api/_lib/ai/telemetry/trace.js", () => ({
  createAiTrace: () => ({
    flush: async () => undefined,
    annotateLastCall: () => undefined,
  }),
}));

// 루트 앱 import 는 무거워(단독 3초대) 첫 테스트가 5초 제한을 먹는다. 수집 단계에서 미리 불러 둔다.
await import("#api/_routes/app.js");

const post = (body: unknown) => callGoal("advice", { method: "POST", body });
const payload = {
  source: "daily",
  origin: "rule",
  probabilitySummary: "요약",
  sections: [{ label: "오늘의 조언", body: "내용" }],
  majorTips: [],
};

describe("POST /api/goal/advice", () => {
  beforeEach(() => {
    fetchAdviceCacheMock.mockReset().mockResolvedValue(null);
    upsertAdviceCacheMock.mockClear();
    fetchStudentRowMock.mockReset().mockResolvedValue(activeRow);
    callTextMock.mockReset().mockRejectedValue(new Error("gemini down"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it.each([
    ["본문이 비었다", {}],
    ["source 가 목록에 없다", { source: "weekly" }],
    ["source 가 문자열이 아니다", { source: 1 }],
  ])("%s 면 400 VALIDATION_FAILED 와 errors 다", async (_n, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect((r.body as { errors: unknown[] }).errors.length).toBeGreaterThan(0);
    expect(fetchAdviceCacheMock).not.toHaveBeenCalled();
  });

  it("오늘 캐시가 있으면 생성 없이 그 payload 를 계약으로 돌려준다", async () => {
    fetchAdviceCacheMock.mockResolvedValue({ payload });
    const r = await post({ source: "daily" });
    expect(r.status).toBe(200);
    expect(advicePostResponse.parse(r.body)).toEqual(payload);
    expect(callTextMock).not.toHaveBeenCalled();
    expect(upsertAdviceCacheMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      "중학생",
      { school_type: "중학교", grade: "중2" },
      "현재 내신 원점수 80점(100점이 최상)",
    ],
    [
      "원점수를 넣고 시작한 고1",
      { school_type: "일반고", grade: "고1" },
      "현재 내신 5.08등급(9등급제, 1이 최상)",
    ],
  ])(
    "%s 의 AI 조언 문장은 성적의 단위와 방향을 적는다",
    async (_n, who, line) => {
      fetchStudentRowMock.mockResolvedValue({
        ...activeRow,
        ...who,
        naesin_scores: { priorNaesinGrade: 80 },
        current_score: 5.08,
        converted_grade: 5.08,
      });
      await post({ source: "intake" });
      const sent = JSON.stringify(callTextMock.mock.calls[0]);
      expect(sent).toContain(line);
      expect(sent).toContain("변환등급 5.08등급(9등급제, 1이 최상)");
    },
  );

  it("캐시가 없으면 규칙 폴백으로 생성해 저장하고 계약으로 돌려준다", async () => {
    const r = await post({ source: "intake" });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    expect(advicePostResponse.parse(r.body)).toMatchObject({
      source: "intake",
      origin: "rule",
    });
    expect(upsertAdviceCacheMock).toHaveBeenCalledTimes(1);
  });
});
