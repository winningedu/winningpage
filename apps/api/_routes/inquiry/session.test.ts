// POST /api/inquiry/session 의 이용 게이트와 새 세션 생성 전 한도 확인(Hono 라우트를 루트 앱으로 부른다).
// 스쿨멘토에서 막히면 기존 코드(403 NO_ENTITLEMENT, 429 QUOTA_EXHAUSTED)에 tenantReason 이 더해진다.

import { sessionResponse } from "@winning/shared/inquiry/session.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import { nonPremiumDb } from "#api/_lib/fakeSupabase.testkit.js";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  readInquiryQuota: vi.fn(),
  loadOpenSession: vi.fn(),
  loadGrowthReports: vi.fn(),
  loadStudentProfile: vi.fn(),
  resendPendingReplies: vi.fn(),
  createSession: vi.fn(),
  loadSessionParts: vi.fn(),
  loadMemberTimeZone: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...nonPremiumDb(),
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
    },
  }),
}));
vi.mock("#api/_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/compose.js")>()),
  readInquiryAccess: mocks.readInquiryAccess,
  readInquiryQuota: mocks.readInquiryQuota,
  loadSessionParts: mocks.loadSessionParts,
}));
vi.mock("#api/_lib/inquiry/db.js", () => ({
  createSession: mocks.createSession,
  loadAssets: vi.fn(async () => []),
  loadGrowthReports: mocks.loadGrowthReports,
  loadOpenSession: mocks.loadOpenSession,
  loadPendingDeepPlanItems: vi.fn(async () => []),
  loadRecordCandidates: vi.fn(async () => []),
  loadStudentProfile: mocks.loadStudentProfile,
  replaceAssets: vi.fn(),
  updateSessionInfo: vi.fn(),
}));
vi.mock("#api/_lib/growth/memberZone.js", () => ({
  loadMemberTimeZone: mocks.loadMemberTimeZone,
}));
vi.mock("#api/_lib/inquiry/reply.js", () => ({
  resendPendingReplies: mocks.resendPendingReplies,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/inquiry/session" };

const INFO = {
  gradeLabel: "고2",
  semester: 1,
  career: "교사",
  area: "subject",
  subject: "수학",
  activityName: null,
};

const EMPTY_QUOTA = {
  quotaTotal: null,
  quotaUsed: null,
  quotaRemaining: null,
  planEndsAt: null,
  planLabel: null,
};

const post = (body: unknown) => callRoute(route, { method: "POST", body });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.readInquiryAccess.mockResolvedValue({
    allowed: true,
    tenantReason: null,
  });
  mocks.readInquiryQuota.mockResolvedValue(EMPTY_QUOTA);
  mocks.loadOpenSession.mockResolvedValue(null);
  mocks.loadGrowthReports.mockResolvedValue([]);
  mocks.loadStudentProfile.mockResolvedValue(null);
  mocks.resendPendingReplies.mockResolvedValue(false);
  mocks.loadMemberTimeZone.mockResolvedValue("UTC");
});

describe("inquiry/session 이용 게이트", () => {
  it("스쿨멘토 진입 거부는 403 NO_ENTITLEMENT 에 tenantReason 을 싣는다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: "catch_all",
    });
    const res = await post({ action: "resume" });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      status: 403,
      code: "NO_ENTITLEMENT",
      tenantReason: "catch_all",
    });
    expect(Object.keys(res.body as object)).not.toContain("ok");
  });

  it("위닝 거부는 추가 필드 없이 같은 403 이다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: null,
    });
    const res = await post({ action: "resume" });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "NO_ENTITLEMENT" });
    expect(Object.keys(res.body as object)).not.toContain("tenantReason");
  });
});

describe("inquiry/session 새 세션 한도", () => {
  it("한도가 0 이면 429 QUOTA_EXHAUSTED 에 tenantReason 을 싣는다", async () => {
    mocks.readInquiryQuota.mockResolvedValue({
      quotaTotal: 3,
      quotaUsed: 3,
      quotaRemaining: 0,
      planEndsAt: "2026-12-01",
      planLabel: null,
      capReason: "month_cap",
    });
    const res = await post({ action: "create", info: INFO });
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({
      code: "QUOTA_EXHAUSTED",
      tenantReason: "month_cap",
    });
  });

  it("위닝은 한도 0 이어도 tenantReason 이 없다", async () => {
    mocks.readInquiryQuota.mockResolvedValue({
      ...EMPTY_QUOTA,
      quotaTotal: 3,
      quotaUsed: 3,
      quotaRemaining: 0,
    });
    const res = await post({ action: "create", info: INFO });
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: "QUOTA_EXHAUSTED" });
    expect(Object.keys(res.body as object)).not.toContain("tenantReason");
  });
});

describe("inquiry/session 요청과 응답", () => {
  it("본문이 올바르지 않으면 400 INVALID_BODY 에 사유 문구가 detail 이다", async () => {
    const res = await post({ action: "nope" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      detail: "action 은 resume 또는 create 여야 해요.",
    });
  });

  it("resume 은 열린 세션이 없으면 session null 의 응답 계약을 지킨다", async () => {
    const res = await post({ action: "resume" });
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(res.body as object)).not.toContain("ok");
    expect(sessionResponse.safeParse(res.body).success).toBe(true);
    expect(res.body).toMatchObject({ session: null, replyResent: false });
  });

  it("POST 가 아니면 405 와 Allow 를 준다", async () => {
    const res = await callRoute(route, { method: "GET" });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe("inquiry/session 읽기 시작 순서", () => {
  it("회신 재전송과 이용 횟수 읽기를 함께 시작한다", async () => {
    const resend = deferred<boolean>();
    mocks.resendPendingReplies.mockReturnValue(resend.promise);
    const pending = post({ action: "resume" });
    await vi.waitFor(() => expect(mocks.readInquiryQuota).toHaveBeenCalled());
    resend.resolve(true);
    const res = await pending;
    expect(res.body).toMatchObject({ replyResent: true });
  });

  it("성장설계 수신 읽기는 프로필 읽기가 끝나기 전에 시작한다", async () => {
    const profile = deferred<null>();
    mocks.loadStudentProfile.mockReturnValue(profile.promise);
    const pending = post({ action: "resume" });
    await vi.waitFor(() => expect(mocks.loadGrowthReports).toHaveBeenCalled());
    profile.resolve(null);
    expect((await pending).status).toBe(200);
  });

  it("새 세션 생성은 성장설계 회차를 한 번만 읽는다(수신 조립이 다시 읽지 않는다)", async () => {
    const row = {
      id: "s1",
      status: "draft",
      grade_label: "고2",
      semester: 1,
      career: "교사",
      area: "subject",
      subject: "수학",
      activity_name: null,
      growth_report_id: null,
      plan_item_id: null,
      reply_pending: false,
      selected_topic_id: null,
      design_report_id: null,
      latest_evaluation_id: null,
      final_report_id: null,
      generation_state: {},
      topic_round_count: 0,
      evaluation_count: 0,
      last_activity_at: "2026-11-30T00:00:00.000Z",
      completed_at: null,
    };
    mocks.readInquiryQuota.mockResolvedValue({
      ...EMPTY_QUOTA,
      quotaRemaining: 2,
    });
    mocks.createSession.mockResolvedValue(row);
    mocks.loadSessionParts.mockResolvedValue({
      session: { id: "s1" },
      assets: [],
      topics: [],
      draft: null,
    });
    const res = await post({ action: "create", info: INFO });
    expect(res.status).toBe(200);
    expect(mocks.loadGrowthReports).toHaveBeenCalledTimes(1);
  });
});

describe("inquiry/session 수신 오래됨 판정의 회원 시간대", () => {
  const REPORT = {
    id: "g1",
    status: "completed",
    issued_at: "2026-04-06T00:00:00.000Z",
    narrative_theme: null,
    grade_subthemes: [],
    stage: "flower",
    axis_scores: [],
    signals: null,
  };
  // 서울로는 6개월 경계(10-05T15:00Z)를 지났고 UTC 로는 아직 안 지난 순간이다.
  const NOW = "2026-10-05T16:00:00.000Z";

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(NOW));
    mocks.loadGrowthReports.mockResolvedValue([REPORT]);
    mocks.loadStudentProfile.mockResolvedValue({
      grade: "고2",
      semester: 1,
      career: null,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["Asia/Seoul", true],
    ["UTC", false],
  ])("회원 시간대 %s 이면 stale 은 %s 다", async (zone, stale) => {
    mocks.loadMemberTimeZone.mockResolvedValue(zone);
    const res = await post({ action: "resume" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ handoff: { stale } });
  });

  it("회원 시간대가 올바르지 않으면 500 이고 대체값을 쓰지 않는다", async () => {
    mocks.loadMemberTimeZone.mockResolvedValue("KST");
    const res = await post({ action: "resume" });
    expect(res.status).toBe(500);
  });
});
