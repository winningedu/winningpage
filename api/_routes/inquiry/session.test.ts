// POST /api/inquiry/session 의 이용 게이트와 새 세션 생성 전 한도 확인(Hono 라우트를 루트 앱으로 부른다).
// 스쿨멘토에서 막히면 기존 코드(403 NO_ENTITLEMENT, 429 QUOTA_EXHAUSTED)에 tenantReason 이 더해진다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionResponse } from "../../../shared/inquiry/session.js";
import { callRoute } from "../../_lib/adminRoute.testkit.js";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  readInquiryQuota: vi.fn(),
  loadOpenSession: vi.fn(),
  loadHandoffView: vi.fn(),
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
vi.mock("../../_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("../../_lib/inquiry/compose.js")>()),
  readInquiryAccess: mocks.readInquiryAccess,
  readInquiryQuota: mocks.readInquiryQuota,
  loadHandoffView: mocks.loadHandoffView,
  loadSessionParts: vi.fn(),
}));
vi.mock("../../_lib/inquiry/db.js", () => ({
  createSession: vi.fn(),
  loadAssets: vi.fn(async () => []),
  loadGrowthReports: vi.fn(async () => []),
  loadOpenSession: mocks.loadOpenSession,
  loadRecordCandidates: vi.fn(async () => []),
  loadStudentProfile: vi.fn(async () => null),
  replaceAssets: vi.fn(),
  updateSessionInfo: vi.fn(),
}));
vi.mock("../../_lib/inquiry/reply.js", () => ({
  resendPendingReplies: vi.fn(async () => false),
}));

import { app } from "../app.js";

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
  mocks.loadHandoffView.mockResolvedValue(null);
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
