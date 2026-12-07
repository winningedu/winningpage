// GET /api/goal/advice 핸들러 테스트, QA 3차 행70("오늘의 조언을 항시 표시").
// 조언 기능 이전에 온보딩한 학생은 캐시 행이 없어 빈 상태만 보였다. GET이 두 소스 모두
// 비어 있을 때 intake 조언을 즉석 생성해 캐시하는지 고정한다. Gemini(callText)는 실패시켜
// 규칙 기반 폴백 경로로 돌린다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adviceGetResponse } from "../../../shared/goal/advice.js";
import { callGoal } from "../../_lib/goal/route.testkit.js";

vi.mock("../../_lib/httpAuth.js", () => ({
  resolveUser: async () => ({ userId: "u1", user: { id: "u1" }, token: "t" }),
}));
vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({}),
}));

const fetchLatestAdviceCacheMock = vi.fn();
const upsertAdviceCacheMock = vi.fn().mockResolvedValue(undefined);
const callTextMock = vi.fn();
const getStudentTimeZoneMock = vi.fn();
const fetchStudentRowMock = vi.fn();
const fetchStudentStateRowMock = vi.fn();
const fetchSubjectTargetsMock = vi.fn();
const fetchRecordsInRangeMock = vi.fn();

vi.mock("../../_lib/goal/repo.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../_lib/goal/repo.js")>();
  return {
    ...actual,
    openGoalSession: async () => ({
      allowed: true,
      supabaseAdmin: {},
      profileId: "profile-1",
    }),
    narrowGoalSession: (session: unknown) => session,
    getStudentTimeZone: (...args: unknown[]) => getStudentTimeZoneMock(...args),
    fetchStudentRow: (...args: unknown[]) => fetchStudentRowMock(...args),
    fetchLatestAdviceCache: (...args: unknown[]) =>
      fetchLatestAdviceCacheMock(...args),
    fetchAdviceCache: async () => null,
    upsertAdviceCache: (...args: unknown[]) => upsertAdviceCacheMock(...args),
    fetchStudentStateRow: (...args: unknown[]) =>
      fetchStudentStateRowMock(...args),
    fetchSubjectTargets: (...args: unknown[]) =>
      fetchSubjectTargetsMock(...args),
    fetchRecordsInRange: (...args: unknown[]) =>
      fetchRecordsInRangeMock(...args),
    fetchTodayRecord: async () => null,
  };
});

vi.mock("../../_lib/ai/gemini.js", () => ({
  callText: (...args: unknown[]) => callTextMock(...args),
}));

vi.mock("../../_lib/ai/telemetry/trace.js", () => ({
  createAiTrace: () => ({
    flush: async () => undefined,
    annotateLastCall: () => undefined,
  }),
}));

// 루트 앱 import 는 무거워(단독 3초대) 첫 테스트가 5초 제한을 먹는다. 수집 단계에서 미리 불러 둔다.
await import("../../_routes/app.js");

async function callGet() {
  const { body } = await callGoal("advice");
  return body as Record<string, unknown>;
}

describe("GET /api/goal/advice", () => {
  beforeEach(() => {
    fetchLatestAdviceCacheMock.mockReset();
    upsertAdviceCacheMock.mockClear();
    callTextMock.mockReset().mockRejectedValue(new Error("gemini down"));
    getStudentTimeZoneMock.mockReset().mockResolvedValue("Asia/Seoul");
    fetchStudentStateRowMock.mockReset().mockResolvedValue(null);
    fetchSubjectTargetsMock.mockReset().mockResolvedValue([]);
    fetchRecordsInRangeMock.mockReset().mockResolvedValue([]);
    fetchStudentRowMock.mockReset().mockResolvedValue({
      onboarded_at: "2026-08-01T00:00:00Z",
      status: "active",
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it.each([
    ["Asia/Seoul", "2026-11-23"],
    ["America/Los_Angeles", "2026-11-22"],
  ])(
    "캐시가 intake와 daily 모두 없으면 Gemini 실패 시 규칙 폴백으로 intake를 즉석 생성해 저장한다(%s)",
    async (timeZone, localDay) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-22T15:30:00Z"));
      getStudentTimeZoneMock.mockResolvedValue(timeZone);
      fetchLatestAdviceCacheMock.mockResolvedValue(null);

      const body = await callGet();
      vi.useRealTimers();

      expect(upsertAdviceCacheMock).toHaveBeenCalledTimes(1);
      expect(upsertAdviceCacheMock.mock.calls[0]?.[1]).toMatchObject({
        profile_id: "profile-1",
        source: "intake",
        generated_for: localDay,
        origin: "rule",
      });
      expect(body).not.toHaveProperty("ok");
      // 규칙 폴백이 만든 본문이 계약 스키마로 읽힌다.
      expect(adviceGetResponse.parse(body)).toMatchObject({ daily: null });
      expect(body.intake).not.toBeNull();
      expect(body.daily).toBeNull();
      expect(body.intakeFor).toBe(localDay);
      expect(body.dailyFor).toBeNull();
    },
  );

  it("학생 확인과 시간대 읽기를 함께 시작한다", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    fetchStudentRowMock.mockReturnValue(
      gate.then(() => ({
        onboarded_at: "2026-08-01T00:00:00Z",
        status: "active",
      })),
    );
    fetchLatestAdviceCacheMock.mockResolvedValue(null);

    const request = callGet();
    await vi.waitFor(() =>
      expect(getStudentTimeZoneMock).toHaveBeenCalledTimes(1),
    );
    release();

    await request;
  });

  it("온보딩 전이면 시간대 읽기가 실패해도 409 not_onboarded 다", async () => {
    fetchStudentRowMock.mockResolvedValue({ onboarded_at: null });
    getStudentTimeZoneMock.mockRejectedValue(
      new Error("읽지 않아야 하는 결과"),
    );

    const { status, body } = await callGoal("advice");

    expect(status).toBe(409);
    expect(body).toMatchObject({ reason: "not_onboarded" });
  });

  it("조언 입력의 학생 상태, 과목 목표, 최근 기록 읽기를 함께 시작한다", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    fetchLatestAdviceCacheMock.mockResolvedValue(null);
    fetchStudentStateRowMock.mockReturnValue(gate.then(() => null));
    fetchSubjectTargetsMock.mockReturnValue(gate.then(() => []));
    fetchRecordsInRangeMock.mockReturnValue(gate.then(() => []));

    const request = callGet();
    await vi.waitFor(() => {
      expect(fetchStudentStateRowMock).toHaveBeenCalledTimes(1);
      expect(fetchSubjectTargetsMock).toHaveBeenCalledTimes(1);
      expect(fetchRecordsInRangeMock).toHaveBeenCalledTimes(1);
    });
    release();

    await request;
  });

  it("intake 행만 있어도 생성과 저장 없이 그 행의 payload를 그대로 돌려준다", async () => {
    const payload = { todayAdvice: "저장된 조언" };
    fetchLatestAdviceCacheMock.mockImplementation(
      async (_db: unknown, _id: string, source: string) =>
        source === "intake" ? { payload, generated_for: "2026-10-28" } : null,
    );

    const body = await callGet();

    expect(upsertAdviceCacheMock).not.toHaveBeenCalled();
    expect(callTextMock).not.toHaveBeenCalled();
    // 응답은 JSON 으로 오가므로 같은 객체가 아니라 같은 내용이다.
    expect(body.intake).toEqual(payload);
    expect(body.intakeFor).toBe("2026-10-28");
    expect(body.daily).toBeNull();
  });
});
