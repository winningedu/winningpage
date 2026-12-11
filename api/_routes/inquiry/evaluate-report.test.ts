// 평가 리포트 라우트의 검증, 이용권, 소유자 격리, 사전 검사 오류 응답 테스트(Hono 라우트를 루트 앱으로 부른다).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  loadSession: vi.fn(),
  loadDraftSubmission: vi.fn(),
  loadTopic: vi.fn(),
  loadDesignReport: vi.fn(),
  runGeneration: vi.fn(),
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
vi.mock("#api/_lib/ai/gemini.js", () => ({
  callStructured: vi.fn(),
  PERFORMANCE_MODEL: "model",
}));
vi.mock("#api/_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/compose.js")>()),
  readInquiryAccess: mocks.readInquiryAccess,
  loadSessionParts: vi.fn(),
}));
vi.mock("#api/_lib/inquiry/db.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/db.js")>()),
  loadDesignReport: mocks.loadDesignReport,
  loadDraftSubmission: mocks.loadDraftSubmission,
  loadSession: mocks.loadSession,
  loadTopic: mocks.loadTopic,
}));
vi.mock("#api/_lib/inquiry/generate.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/generate.js")>()),
  runGeneration: mocks.runGeneration,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/inquiry/evaluate-report" };

const sessionRow = (over: Record<string, unknown> = {}) => ({
  id: SID,
  status: "in_progress",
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
  latest_evaluation_id: null,
  final_report_id: null,
  generation_state: {},
  topic_round_count: 1,
  evaluation_count: 0,
  last_activity_at: "2026-11-30T00:00:00.000Z",
  completed_at: null,
  ...over,
});

const run = (body: unknown = { sessionId: SID }) =>
  callRoute(route, { method: "POST", body });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.readInquiryAccess.mockResolvedValue({
    allowed: true,
    tenantReason: null,
  });
  mocks.loadSession.mockResolvedValue(sessionRow());
  mocks.loadDraftSubmission.mockResolvedValue(null);
});

describe("evaluate-report", () => {
  it("본문이 올바르지 않으면 400 INVALID_BODY 이다", async () => {
    const res = await run({ sessionId: "x" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      detail: "sessionId 가 올바르지 않아요.",
    });
  });

  it("이용권이 없으면 403 NO_ENTITLEMENT 에 tenantReason 을 싣는다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: "grace",
    });
    const res = await run();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: "NO_ENTITLEMENT",
      tenantReason: "grace",
    });
  });

  it("남의 세션이나 없는 세션은 본인 id 로 찾아 404 SESSION_NOT_FOUND 이다", async () => {
    mocks.loadSession.mockResolvedValue(null);
    const res = await run();
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "SESSION_NOT_FOUND" });
    expect(mocks.loadSession).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
    );
  });

  it("초안 작성본이 없으면 409 NO_SUBMISSION 이고 모델을 부르지 않는다", async () => {
    const res = await run();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "NO_SUBMISSION" });
    expect(mocks.runGeneration).not.toHaveBeenCalled();
    expect(Object.keys(res.body as object)).not.toContain("ok");
  });

  it("POST 가 아니면 405 와 Allow 를 준다", async () => {
    const res = await callRoute(route, { method: "GET" });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });
});

describe("evaluate-report 읽기 시작 순서", () => {
  it("초안 읽기가 끝나기 전에 주제와 설계 리포트 읽기를 시작한다", async () => {
    let release!: () => void;
    mocks.loadDraftSubmission.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve(null);
      }),
    );
    mocks.loadTopic.mockResolvedValue(null);
    mocks.loadDesignReport.mockResolvedValue(null);
    const pending = run();
    await vi.waitFor(() => expect(mocks.loadDesignReport).toHaveBeenCalled());
    expect(mocks.loadTopic).toHaveBeenCalledTimes(1);
    release();
    expect((await pending).status).toBe(409);
  });

  it("초안이 없으면 주제 읽기가 실패해도 응답은 NO_SUBMISSION 이다", async () => {
    mocks.loadTopic.mockRejectedValue(new Error("topic down"));
    mocks.loadDesignReport.mockRejectedValue(new Error("design down"));
    const res = await run();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "NO_SUBMISSION" });
  });
});
