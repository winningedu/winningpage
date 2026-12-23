// POST /api/inquiry/finalize 의 검증, 이용권, 소유자 격리, 단계 게이트와 성공 응답 계약(Hono 라우트를 루트 앱으로 부른다).

import { finalizeResponse } from "@winning/shared/inquiry/finalize.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  loadSession: vi.fn(),
  callFinalizeRpc: vi.fn(),
  setReplyPending: vi.fn(),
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
}));
vi.mock("#api/_lib/inquiry/evaluateDb.js", () => ({
  callFinalizeRpc: mocks.callFinalizeRpc,
  setReplyPending: mocks.setReplyPending,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/inquiry/finalize" };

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

const FIELDS = {
  topic: "주제",
  concept: "개념",
  method: "방법",
  result: "결과",
  limitation: "한계",
  numbers: [],
  sources: [],
};

const post = (body: unknown) => callRoute(route, { method: "POST", body });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.readInquiryAccess.mockResolvedValue({
    allowed: true,
    tenantReason: null,
  });
  mocks.loadSession.mockResolvedValue(
    sessionRow({ design_report_id: "d1", latest_evaluation_id: "e1" }),
  );
  mocks.callFinalizeRpc.mockResolvedValue({
    status: "completed",
    activityRecordId: "ar1",
    finalReportId: "fr1",
  });
});

describe("inquiry/finalize", () => {
  it("비어 있는 항목이 있으면 400 INVALID_BODY 에 missing 을 싣는다", async () => {
    const res = await post({
      sessionId: SID,
      fields: { ...FIELDS, topic: "" },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      detail: "비어 있는 항목이 있어요.",
      missing: ["topic"],
    });
  });

  it("남의 세션이나 없는 세션은 본인 id 로 찾아 404 SESSION_NOT_FOUND 이다", async () => {
    mocks.loadSession.mockResolvedValue(null);
    const res = await post({ sessionId: SID, fields: FIELDS });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "SESSION_NOT_FOUND" });
    expect(mocks.loadSession).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
    );
  });

  it("평가가 없으면 409 STEP_ORDER 이고 확정 RPC 를 부르지 않는다", async () => {
    mocks.loadSession.mockResolvedValue(sessionRow({ design_report_id: "d1" }));
    const res = await post({ sessionId: SID, fields: FIELDS });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STEP_ORDER",
      detail: "평가 리포트를 먼저 받아 주세요.",
    });
    expect(mocks.callFinalizeRpc).not.toHaveBeenCalled();
  });

  it("성공하면 응답 계약을 지키고 과제가 없으면 replySent 는 null 이다(ok 필드 없음)", async () => {
    const res = await post({ sessionId: SID, fields: FIELDS });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object)).not.toContain("ok");
    expect(finalizeResponse.safeParse(res.body).success).toBe(true);
    expect(res.body).toMatchObject({
      status: "completed",
      activityRecordId: "ar1",
      finalReportId: "fr1",
      replySent: null,
    });
    expect(mocks.callFinalizeRpc).toHaveBeenCalledWith(
      expect.anything(),
      SID,
      "u1",
      FIELDS,
    );
  });

  it("이미 확정된 세션의 재요청은 단계 검사 없이 RPC 결과를 돌려준다", async () => {
    mocks.loadSession.mockResolvedValue(sessionRow({ status: "completed" }));
    mocks.callFinalizeRpc.mockResolvedValue({
      status: "already_completed",
      activityRecordId: "ar1",
      finalReportId: "fr1",
    });
    const res = await post({ sessionId: SID, fields: FIELDS });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "already_completed" });
  });
});
