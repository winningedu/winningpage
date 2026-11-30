// GET /api/inquiry/reports 의 쿼리 검증, 이용권, 소유자 격리와 목록 응답 계약(Hono 라우트를 루트 앱으로 부른다).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportsListResponse } from "../../../shared/inquiry/reports.js";
import { callRoute } from "../../_lib/adminRoute.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  loadSession: vi.fn(),
  loadOpenSession: vi.fn(),
  listCompletedSessions: vi.fn(),
  listArchivedSessions: vi.fn(),
}));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
    },
  }),
}));
vi.mock("../../_lib/growth/memberZone.js", () => ({
  loadMemberTimeZone: async () => "Asia/Seoul",
}));
vi.mock("../../_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("../../_lib/inquiry/compose.js")>()),
  readInquiryAccess: mocks.readInquiryAccess,
}));
vi.mock("../../_lib/inquiry/db.js", () => ({
  listArchivedSessions: mocks.listArchivedSessions,
  listCompletedSessions: mocks.listCompletedSessions,
  loadDraftSubmission: vi.fn(),
  loadLatestRoundTopics: vi.fn(async () => []),
  loadLatestSubmission: vi.fn(),
  loadOpenSession: mocks.loadOpenSession,
  loadPlanItem: vi.fn(),
  loadReport: vi.fn(),
  loadReportsByIds: vi.fn(async () => []),
  loadSession: mocks.loadSession,
  loadSubmission: vi.fn(),
  loadTopic: vi.fn(),
  loadTopicsByIds: vi.fn(async () => []),
}));

import { app } from "../app.js";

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
