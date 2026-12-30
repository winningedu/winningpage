// apps/api/_routes/goal/report.ts 순수 함수 검증 — advice.test.ts와 동일 방침: DB I/O가 있는 핸들러
// 전체(openGoalSession/checkLinkedPair/buildGrowthReport 등)는 여기서 돌리지 않고,
// 분리 가능한 순수 함수(snapshotBounds)와 요청 형식, 응답 계약, 학부모 판정을 검증한다. studentId 분기의 실제 인증,
// 권한 게이트(본인 조회 200 / 연결된 자녀 200 / 미연결 403 NOT_LINKED)는 로컬 스택
// QA로 확인한다(다른 goal 라우트도 같은 컨벤션 — 핸들러 단위 테스트 파일이 없다).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({ userId: "u1", user: { id: "u1" }, token: "t" }),
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({}),
}));

const repo = vi.hoisted(() => ({
  student: {} as Record<string, unknown>,
  timeZone: "Asia/Seoul",
  linked: true,
  // 요청자가 그 연결의 학부모인지. 연결은 양방향이라 자녀가 학부모 것을 열 수도 있다.
  requesterIsParent: true,
  // 읽기가 함께 시작하는지 보려고 어떤 읽기를 풀기 전까지 붙잡아 둔다.
  studentHold: null as Promise<void> | null,
  recordsHold: null as Promise<void> | null,
  cohortRecordsHold: null as Promise<void> | null,
  timeZoneCalls: 0,
  logCalls: 0,
  earliestCalls: 0,
  directionRows: [] as Record<string, unknown>[],
  // 학부모 판정 DB 함수의 응답과 받은 인자. 프리미엄이 아닌 학생에게는 늘 참이다.
  verdict: { data: true, error: null } as {
    data: boolean | null;
    error: { message: string } | null;
  },
  judged: [] as unknown[],
}));

vi.mock("#api/_lib/growth/report/parentAccess.js", () => ({
  isParentOfChild: async () => repo.requesterIsParent,
}));

vi.mock("#api/_lib/goal/repo.js", () => ({
  openGoalSession: async () => ({
    supabaseAdmin: {
      rpc: async (name: string, args: unknown) => {
        repo.judged.push({ name, args });
        return repo.verdict;
      },
    },
    profileId: "student-1",
    allowed: true,
  }),
  narrowGoalSession: (s: { supabaseAdmin: unknown; profileId: string }) => s,
  fetchStudentRow: async () => {
    await repo.studentHold;
    return repo.student;
  },
  checkLinkedPair: async () => repo.linked,
  hasGoalAccessFor: async () => true,
  getStudentTimeZone: async () => {
    repo.timeZoneCalls += 1;
    return repo.timeZone;
  },
  fetchRecordsInRange: async () => {
    await repo.recordsHold;
    return [];
  },
  fetchTimerSessionsInRange: async () => [],
  fetchPlanTasksInRange: async () => [],
  fetchActiveCohortProfileIds: async () => [],
  fetchMentorComment: async () => null,
  fetchDailyRecordsForProfilesInRange: async () => {
    await repo.cohortRecordsHold;
    return [];
  },
  fetchProbabilityLogAtOrBefore: async () => {
    repo.logCalls += 1;
    return null;
  },
  listGoalDirectionReports: async () => repo.directionRows,
  fetchEarliestProbabilityLog: async () => {
    repo.earliestCalls += 1;
    return null;
  },
}));

import { reportResponse } from "@winning/shared/goal/report.js";
import { snapshotBounds } from "#api/_lib/goal/growthReport.js";
import { callGoal } from "#api/_lib/goal/route.testkit.js";

async function getReport(query: Record<string, string>) {
  const { status, body } = await callGoal("report", { query });
  return {
    status,
    report: (body as Record<string, unknown>).report as Record<string, unknown>,
  };
}

describe("성장 리포트 기간 선택 목록", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T03:00:00Z"));
    repo.timeZone = "Asia/Seoul";
    repo.student = {
      onboarded_at: "2026-10-01T00:00:00Z",
      status: "active",
      actual_start_date: "2026-11-04",
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("주간 응답에 periodOptions와 activePeriod가 실린다", async () => {
    const { status, report } = await getReport({ type: "weekly" });
    expect(status).toBe(200);
    expect(report.activePeriod).toBe("2026-11-23");
    expect(report.periodOptions).toEqual([
      { value: "2026-11-23", label: "이번 주 11.23 ~ 11.29" },
      { value: "2026-11-16", label: "11.16 ~ 11.22" },
      { value: "2026-11-09", label: "11.9 ~ 11.15" },
      { value: "2026-11-02", label: "11.2 ~ 11.8" },
    ]);
  });

  test("월간 응답에 periodOptions와 activePeriod가 실린다", async () => {
    const { report } = await getReport({ type: "monthly" });
    expect(report.activePeriod).toBe("2026-11");
    expect(report.periodOptions).toEqual([
      { value: "2026-11", label: "이번 달 2026년 11월" },
    ]);
  });

  test("지난 주 period를 주면 그 주가 activePeriod다", async () => {
    const { report } = await getReport({
      type: "weekly",
      period: "2026-11-11",
    });
    expect(report.activePeriod).toBe("2026-11-09");
    expect(report.periodLabel).toBe("2026-11-09 ~ 2026-11-15");
  });

  test("actual_start_date가 없으면 onboarded_at을 학생 시간대 날짜로 바꿔 시작일로 쓴다", async () => {
    repo.student = {
      onboarded_at: "2026-11-08T16:00:00Z",
      status: "active",
      actual_start_date: null,
    };
    // 서울 기준 11-09(월)이므로 첫 항목은 11.9 주다. UTC 날짜였다면 11-08 이라 11.2 주가 나온다.
    const { report } = await getReport({ type: "weekly" });
    const options = report.periodOptions as { value: string }[];
    expect(options.map((o) => o.value)).toEqual([
      "2026-11-23",
      "2026-11-16",
      "2026-11-09",
    ]);
  });
});

describe("리포트 요청 형식과 응답", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    repo.linked = true;
    repo.timeZone = "Asia/Seoul";
    repo.student = {
      onboarded_at: "2026-10-01T00:00:00Z",
      status: "active",
      actual_start_date: "2026-11-04",
    };
  });

  test.each([
    ["type 이 없다", {}],
    ["type 이 목록에 없다", { type: "yearly" }],
    ["track 이 목록에 없다", { type: "direction", track: "x" }],
    ["studentId 가 uuid 가 아니다", { type: "weekly", studentId: "abc-123" }],
    ["studentId 가 비었다", { type: "weekly", studentId: "" }],
  ])("%s 면 400 VALIDATION_FAILED 와 errors 다", async (_n, query) => {
    const r = await callGoal("report", { query });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect((r.body as { errors: unknown[] }).errors.length).toBeGreaterThan(0);
  });

  test("direction 에 studentId 를 함께 보내면 400 이고 문구는 그대로다", async () => {
    const r = await callGoal("report", {
      query: {
        type: "direction",
        studentId: "123e4567-e89b-12d3-a456-426614174000",
      },
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      detail: "studentId는 weekly|monthly 조회에서만 사용할 수 있습니다.",
    });
  });

  test("연결되지 않은 자녀면 403 NOT_LINKED 다", async () => {
    repo.linked = false;
    const r = await callGoal("report", {
      query: {
        type: "weekly",
        studentId: "123e4567-e89b-12d3-a456-426614174000",
      },
    });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "NOT_LINKED" });
  });

  test("성공과 거절 응답 모두 저장하지 말라고 알린다", async () => {
    const ok = await callGoal("report", { query: { type: "weekly" } });
    repo.linked = false;
    const refused = await callGoal("report", {
      query: {
        type: "weekly",
        studentId: "123e4567-e89b-12d3-a456-426614174000",
      },
    });

    expect([ok.status, refused.status]).toEqual([200, 403]);
    expect(ok.headers["cache-control"]).toBe("no-store");
    expect(refused.headers["cache-control"]).toBe("no-store");
  });

  test("주간 리포트를 계약으로 읽고 ok 필드가 없다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T03:00:00Z"));
    const r = await callGoal("report", { query: { type: "weekly" } });
    vi.useRealTimers();
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    expect(reportResponse.parse(r.body)).toMatchObject({
      report: { activePeriod: "2026-11-23" },
    });
  });
});

describe("학부모 판정", () => {
  const CHILD = "123e4567-e89b-12d3-a456-426614174000";
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-24T03:00:00Z"));
    repo.linked = true;
    repo.requesterIsParent = true;
    repo.verdict = { data: true, error: null };
    repo.judged = [];
    repo.timeZone = "Asia/Seoul";
    repo.student = {
      onboarded_at: "2026-10-01T00:00:00Z",
      status: "active",
      actual_start_date: "2026-11-04",
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test.each([
    [
      { type: "weekly", period: "2026-11-11" },
      "2026-11-08T15:00:00.000Z",
      "2026-11-15T14:59:59.999Z",
    ],
    [
      { type: "monthly" },
      "2026-10-31T15:00:00.000Z",
      "2026-11-30T14:59:59.999Z",
    ],
  ])(
    "%o 는 요청한 기간을 학생 시간대의 시각 구간으로 넘긴다",
    async (query, from, to) => {
      const r = await callGoal("report", {
        query: { ...query, studentId: CHILD },
      });
      expect(r.status).toBe(200);
      expect(repo.judged).toEqual([
        {
          name: "fn_premium_parent_can_view",
          args: {
            p_parent: "student-1",
            p_student: CHILD,
            p_from: from,
            p_to: to,
          },
        },
      ]);
    },
  );

  test("판정이 참이면 학생 본인이 받는 리포트와 같다", async () => {
    const self = await callGoal("report", { query: { type: "weekly" } });
    expect(repo.judged).toEqual([]);
    const parent = await callGoal("report", {
      query: { type: "weekly", studentId: CHILD },
    });
    expect(parent.body).toEqual(self.body);
  });

  test("판정이 거짓이면 403 이고 리포트가 없다", async () => {
    repo.verdict = { data: false, error: null };
    const r = await callGoal("report", {
      query: { type: "weekly", studentId: CHILD },
    });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
    expect(r.body).not.toHaveProperty("report");
  });

  test("연결된 자녀가 학부모의 리포트를 열면 판정하지 않는다", async () => {
    repo.requesterIsParent = false;
    repo.verdict = { data: false, error: null };
    const r = await callGoal("report", {
      query: { type: "weekly", studentId: CHILD },
    });
    expect(r.status).toBe(200);
    expect(repo.judged).toEqual([]);
  });

  test("판정 조회가 실패하면 500 이다", async () => {
    repo.verdict = { data: null, error: { message: "down" } };
    const r = await callGoal("report", {
      query: { type: "weekly", studentId: CHILD },
    });
    expect(r.status).toBe(500);
  });
});

describe("snapshotBounds, 리포트 확률 스냅샷 경계", () => {
  test("서울 학생은 [현지 시작, 다음 현지 시작) 이다", () => {
    expect(
      snapshotBounds({ start: "2026-11-16", end: "2026-11-22" }, "Asia/Seoul"),
    ).toEqual({
      startIso: "2026-11-15T15:00:00.000Z",
      endExclusiveIso: "2026-11-22T15:00:00.000Z",
    });
  });

  test("LA 학생은 같은 기간이 8시간 대 뒤로 밀린다", () => {
    expect(
      snapshotBounds(
        { start: "2026-11-16", end: "2026-11-22" },
        "America/Los_Angeles",
      ),
    ).toEqual({
      startIso: "2026-11-16T08:00:00.000Z",
      endExclusiveIso: "2026-11-23T08:00:00.000Z",
    });
  });
});

describe("리포트 읽기", () => {
  const hold = () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { gate, release };
  };

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    repo.linked = true;
    repo.timeZone = "Asia/Seoul";
    repo.studentHold = null;
    repo.recordsHold = null;
    repo.cohortRecordsHold = null;
    repo.timeZoneCalls = 0;
    repo.logCalls = 0;
    repo.earliestCalls = 0;
    repo.student = {
      onboarded_at: "2026-10-01T00:00:00Z",
      status: "active",
      actual_start_date: "2026-11-04",
    };
  });

  test("학생 확인과 시간대 읽기를 함께 시작한다", async () => {
    const { gate, release } = hold();
    repo.studentHold = gate;

    const request = getReport({ type: "weekly" });
    await vi.waitFor(() => expect(repo.timeZoneCalls).toBe(1));
    release();

    expect((await request).status).toBe(200);
  });

  test("온보딩 전이면 409 not_onboarded 다", async () => {
    repo.student = { onboarded_at: null };

    const { status } = await getReport({ type: "weekly" });

    expect(status).toBe(409);
  });

  test("합격 가능성 스냅샷 읽기를 기록 읽기와 함께 시작한다", async () => {
    const { gate, release } = hold();
    repo.recordsHold = gate;

    const request = getReport({ type: "weekly" });
    await vi.waitFor(() => expect(repo.logCalls).toBe(2));
    release();

    expect((await request).status).toBe(200);
  });

  test("기간 이전 스냅샷이 없으면 처음 스냅샷 읽기를 코호트 기록 읽기와 함께 시작한다", async () => {
    const { gate, release } = hold();
    repo.cohortRecordsHold = gate;

    const request = getReport({ type: "weekly" });
    await vi.waitFor(() => expect(repo.earliestCalls).toBe(1));
    release();

    expect((await request).status).toBe(200);
  });
});

describe("저장된 학습방향 리포트 읽기", () => {
  const stored = {
    kind: "naesin",
    sourceType: "intake",
    sourceLabel: "내 현재 위치",
    generatedAt: "2026-11-24T03:00:00.000Z",
    scaleMax: 5,
    overallAverage: null,
    subjectAverage: [{ key: "korean", label: "국어", grade: null }],
    studentType: { title: "유형", summary: "요약" },
    subjectReports: [
      {
        key: "korean",
        label: "국어",
        grade: null,
        percentile: null,
        pyramidLevel: null,
        status: "상태",
        direction: "방향",
        books: [],
      },
    ],
  };
  const row = (payload: unknown) => ({
    id: "r1",
    source_label: "내 현재 위치",
    payload,
  });

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    repo.timeZone = "Asia/Seoul";
    repo.student = {
      onboarded_at: "2026-10-01T00:00:00Z",
      status: "active",
    };
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("형식이 맞는 payload 는 200 으로 읽는다", async () => {
    repo.directionRows = [row(stored)];
    const r = await callGoal("report", { query: { type: "direction" } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      report: { scaleMax: 5, summary: { typeLabel: "유형" } },
    });
  });

  const graded = (extra: object) => ({
    ...stored,
    subjectReports: [{ ...stored.subjectReports[0], grade: 2.75, ...extra }],
  });

  test.each([
    [
      "원점수가 저장된 카드는 점수를 먼저 쓴다",
      { score: 82.8 },
      "82.8점 (5등급제 환산 2.75등급)",
    ],
    ["원점수 0 도 점수다", { score: 0 }, "0점 (5등급제 환산 2.75등급)"],
    ["점수 칸이 없는 지난 리포트는 등급만 쓴다", {}, "2.75 등급"],
  ])("%s", async (_name, extra, badge) => {
    repo.directionRows = [row(graded(extra))];
    const r = await callGoal("report", { query: { type: "direction" } });
    expect(r.body).toMatchObject({ report: { subjects: [{ badge }] } });
  });

  test("형식이 깨진 payload 는 500 problem 이고 로그에는 경로만 남는다", async () => {
    repo.directionRows = [row({ ...stored, scaleMax: 7, sourceLabel: "비밀" })];
    const r = await callGoal("report", { query: { type: "direction" } });
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "INTERNAL_ERROR" });
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("scaleMax");
    expect(logged).not.toContain("비밀");
  });
});
