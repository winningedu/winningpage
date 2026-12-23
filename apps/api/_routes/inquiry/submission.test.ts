// POST /api/inquiry/submission 의 검증, 이용권, 소유자 격리, 단계 게이트와 성공 응답 계약(Hono 라우트를 루트 앱으로 부른다).

import { submissionResponse } from "@winning/shared/inquiry/submission.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  loadSession: vi.fn(),
  upsertDraftSubmission: vi.fn(),
  touchSession: vi.fn(),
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
vi.mock("#api/_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/compose.js")>()),
  readInquiryAccess: mocks.readInquiryAccess,
}));
vi.mock("#api/_lib/inquiry/db.js", () => ({
  loadSession: mocks.loadSession,
  touchSession: mocks.touchSession,
  upsertDraftSubmission: mocks.upsertDraftSubmission,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/inquiry/submission" };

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
  selected_topic_id: null,
  design_report_id: null,
  latest_evaluation_id: null,
  final_report_id: null,
  generation_state: {},
  topic_round_count: 0,
  evaluation_count: 0,
  last_activity_at: "2026-11-30T00:00:00.000Z",
  completed_at: null,
  ...over,
});

const SECTIONS = {
  I: "가",
  II: "나",
  III: "",
  IV: "",
  V: "",
  VI: "",
  VII: "",
  VIII: "",
};

const post = (body: unknown) => callRoute(route, { method: "POST", body });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.readInquiryAccess.mockResolvedValue({
    allowed: true,
    tenantReason: null,
  });
  mocks.loadSession.mockResolvedValue(
    sessionRow({ design_report_id: "d1", selected_topic_id: "t1" }),
  );
});

describe("inquiry/submission", () => {
  it("본문이 올바르지 않으면 400 INVALID_BODY 이다", async () => {
    const res = await post({ sessionId: SID, sections: "가" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      detail: "sections 는 절별 문자열 객체여야 해요.",
    });
  });

  it("이용권이 없으면 403 NO_ENTITLEMENT 이다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: null,
    });
    const res = await post({ sessionId: SID, sections: SECTIONS });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "NO_ENTITLEMENT" });
  });

  it("남의 세션이나 없는 세션은 본인 id 로 찾아 404 SESSION_NOT_FOUND 이다", async () => {
    mocks.loadSession.mockResolvedValue(null);
    const res = await post({ sessionId: SID, sections: SECTIONS });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "SESSION_NOT_FOUND" });
    expect(mocks.loadSession).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
    );
  });

  it("설계 리포트가 없으면 409 STEP_ORDER 이다", async () => {
    mocks.loadSession.mockResolvedValue(sessionRow());
    const res = await post({ sessionId: SID, sections: SECTIONS });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STEP_ORDER",
      detail: "설계 리포트를 먼저 만들어 주세요.",
    });
  });

  it("성공하면 서버가 센 글자 수로 저장하고 응답 계약을 지킨다(ok 필드 없음)", async () => {
    mocks.upsertDraftSubmission.mockResolvedValue({
      id: "sub1",
      revision: 1,
      sections: SECTIONS,
      char_counts: { I: 1, II: 1, III: 0, IV: 0, V: 0, VI: 0, VII: 0, VIII: 0 },
      is_draft: true,
      updated_at: "2026-11-30T00:00:00.000Z",
    });
    const res = await post({ sessionId: SID, sections: SECTIONS });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object)).not.toContain("ok");
    expect(submissionResponse.safeParse(res.body).success).toBe(true);
    expect(mocks.upsertDraftSubmission).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
      SECTIONS,
      expect.objectContaining({ I: 1, II: 1 }),
    );
    expect(mocks.touchSession).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
      expect.any(String),
    );
  });
});
