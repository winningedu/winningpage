// GET /api/inquiry/reports 의 쿼리 검증, 이용권, 소유자 격리와 목록 응답 계약(Hono 라우트를 루트 앱으로 부른다).

import { reportsListResponse } from "@winning/shared/inquiry/reports.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  loadSession: vi.fn(),
  loadOpenSession: vi.fn(),
  listCompletedSessions: vi.fn(),
  listArchivedSessions: vi.fn(),
  loadMemberTimeZone: vi.fn(),
  loadSessionParts: vi.fn(),
  loadTopic: vi.fn(),
  loadReport: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
    },
  }),
}));
vi.mock("#api/_lib/growth/memberZone.js", () => ({
  loadMemberTimeZone: mocks.loadMemberTimeZone,
}));
vi.mock("#api/_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/compose.js")>()),
  readInquiryAccess: mocks.readInquiryAccess,
  loadHandoffView: vi.fn(async () => null),
  loadSessionParts: mocks.loadSessionParts,
}));
vi.mock("#api/_lib/inquiry/db.js", () => ({
  listArchivedSessions: mocks.listArchivedSessions,
  listCompletedSessions: mocks.listCompletedSessions,
  loadDraftSubmission: vi.fn(),
  loadLatestRoundTopics: vi.fn(async () => []),
  loadLatestSubmission: vi.fn(),
  loadOpenSession: mocks.loadOpenSession,
  loadPlanItem: vi.fn(),
  loadReport: mocks.loadReport,
  loadReportsByIds: vi.fn(async () => []),
  loadSession: mocks.loadSession,
  loadSubmission: vi.fn(),
  loadTopic: mocks.loadTopic,
  loadTopicsByIds: vi.fn(async () => []),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/inquiry/reports" };

const get = (query?: Record<string, string>) =>
  callRoute(route, { method: "GET", ...(query ? { query } : {}) });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.readInquiryAccess.mockResolvedValue({
    allowed: true,
    tenantReason: null,
  });
  mocks.listCompletedSessions.mockResolvedValue([]);
  mocks.listArchivedSessions.mockResolvedValue([]);
  mocks.loadOpenSession.mockResolvedValue(null);
  mocks.loadMemberTimeZone.mockResolvedValue("Asia/Seoul");
});

describe("inquiry/reports", () => {
  it("sessionId 가 uuid 가 아니면 400 INVALID_QUERY 이다", async () => {
    const res = await get({ sessionId: "nope" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_QUERY",
      detail: "sessionId 가 올바르지 않아요.",
    });
  });

  it("이용권이 없으면 403 NO_ENTITLEMENT 에 tenantReason 을 싣는다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: "outside_period",
    });
    const res = await get();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: "NO_ENTITLEMENT",
      tenantReason: "outside_period",
    });
  });

  it("남의 세션이나 없는 세션의 상세는 본인 id 로 찾아 404 SESSION_NOT_FOUND 이다", async () => {
    mocks.loadSession.mockResolvedValue(null);
    const res = await get({ sessionId: SID });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "SESSION_NOT_FOUND" });
    expect(mocks.loadSession).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
    );
  });

  it("목록은 회원 시간대와 빈 목록을 담은 응답 계약을 지킨다(ok 필드 없음)", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(res.body as object)).not.toContain("ok");
    expect(reportsListResponse.safeParse(res.body).success).toBe(true);
    expect(res.body).toMatchObject({
      timeZone: "Asia/Seoul",
      items: [],
      open: null,
      archived: [],
    });
  });

  it("GET 만 받는다(405 와 Allow)", async () => {
    const res = await callRoute(route, { method: "POST", body: {} });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("GET, HEAD");
  });
});

describe("inquiry/reports 상세 읽기 시작 순서", () => {
  const row = {
    id: SID,
    status: "completed",
    grade_label: "고2",
    semester: 1,
    career: "의사",
    area: "subject",
    subject: "생명과학",
    activity_name: null,
    growth_report_id: null,
    plan_item_id: null,
    reply_pending: false,
    selected_topic_id: "t1",
    design_report_id: "d1",
    latest_evaluation_id: "e1",
    final_report_id: "f1",
    generation_state: {},
    topic_round_count: 1,
    evaluation_count: 1,
    last_activity_at: "2026-11-30T00:00:00.000Z",
    completed_at: "2026-11-30T00:00:00.000Z",
  };
  const parts = {
    session: { id: SID },
    assets: [],
    topics: [],
    draft: { id: "sub1" },
  };

  it("세션 부품, 주제, 리포트 읽기를 앞선 읽기가 끝나기 전에 모두 시작한다", async () => {
    mocks.loadSession.mockResolvedValue(row);
    let release!: () => void;
    mocks.loadSessionParts.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve(parts);
      }),
    );
    mocks.loadTopic.mockResolvedValue(null);
    mocks.loadReport.mockResolvedValue(null);
    const pending = get({ sessionId: SID });
    await vi.waitFor(() => expect(mocks.loadReport).toHaveBeenCalledTimes(3));
    expect(mocks.loadTopic).toHaveBeenCalledTimes(1);
    release();
    await pending;
  });

  it("세션 부품 읽기가 실패하면 다른 읽기가 실패해도 그 오류가 응답이 된다", async () => {
    mocks.loadSession.mockResolvedValue(row);
    mocks.loadSessionParts.mockRejectedValue(new Error("parts down"));
    mocks.loadTopic.mockRejectedValue(new Error("topic down"));
    mocks.loadReport.mockRejectedValue(new Error("report down"));
    const res = await get({ sessionId: SID });
    expect(res.status).toBe(500);
  });
});

describe("inquiry/reports 목록 읽기 시작 순서", () => {
  it("목록 읽기가 끝나기 전에 시간대 읽기를 시작한다", async () => {
    let release!: () => void;
    mocks.listCompletedSessions.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve([]);
      }),
    );
    const pending = get();
    await vi.waitFor(() => expect(mocks.loadMemberTimeZone).toHaveBeenCalled());
    release();
    const res = await pending;
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ timeZone: "Asia/Seoul" });
  });
});
