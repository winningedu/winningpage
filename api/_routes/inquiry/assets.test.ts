// POST /api/inquiry/assets 의 검증, 이용권, 소유자 격리, 단계 게이트와 성공 응답 계약(Hono 라우트를 루트 앱으로 부른다).

import { assetsResponse } from "@winning/shared/inquiry/assets.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";

const mocks = vi.hoisted(() => ({
  readInquiryAccess: vi.fn(),
  loadSession: vi.fn(),
  loadPlanItem: vi.fn(),
  loadRecordsByIds: vi.fn(),
  replaceAssets: vi.fn(),
  updatePlanItem: vi.fn(),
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
  loadPlanItem: mocks.loadPlanItem,
  loadRecordsByIds: mocks.loadRecordsByIds,
  loadSession: mocks.loadSession,
  replaceAssets: mocks.replaceAssets,
  updatePlanItem: mocks.updatePlanItem,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/inquiry/assets" };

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

const ONELINE = { kind: "oneline", text: "세포 분열 주제" };

const post = (body: unknown) => callRoute(route, { method: "POST", body });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.readInquiryAccess.mockResolvedValue({
    allowed: true,
    tenantReason: null,
  });
  mocks.loadSession.mockResolvedValue(sessionRow());
  mocks.loadRecordsByIds.mockResolvedValue([]);
});

describe("inquiry/assets 요청과 권한", () => {
  it("본문이 올바르지 않으면 400 INVALID_BODY 에 사유 문구가 detail 이다", async () => {
    const res = await post({ sessionId: "x", items: [], planItemId: null });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      detail: "sessionId 가 올바르지 않아요.",
    });
  });

  it("이용권이 없으면 403 NO_ENTITLEMENT 에 tenantReason 을 싣는다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: "disabled",
    });
    const res = await post({ sessionId: SID, items: [], planItemId: null });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: "NO_ENTITLEMENT",
      tenantReason: "disabled",
    });
  });

  it("남의 세션이나 없는 세션은 본인 id 로 찾아 404 SESSION_NOT_FOUND 이다", async () => {
    mocks.loadSession.mockResolvedValue(null);
    const res = await post({ sessionId: SID, items: [], planItemId: null });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "SESSION_NOT_FOUND" });
    expect(mocks.loadSession).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
    );
  });

  it("설계 리포트가 있는 세션은 409 SESSION_LOCKED 이다", async () => {
    mocks.loadSession.mockResolvedValue(sessionRow({ design_report_id: "d1" }));
    const res = await post({ sessionId: SID, items: [], planItemId: null });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "SESSION_LOCKED",
      detail: "설계 리포트가 만들어진 뒤에는 출발 활동을 바꿀 수 없어요.",
    });
  });

  it("POST 가 아니면 405 와 Allow 를 준다", async () => {
    const res = await callRoute(route, { method: "GET" });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });
});

describe("inquiry/assets 자산 검증과 저장", () => {
  it("자산 검증 실패는 400 INVALID_BODY 에 assetCode 와 index 를 싣는다(code 는 problem 코드다)", async () => {
    const res = await post({
      sessionId: SID,
      items: [{ kind: "oneline", text: "   " }],
      planItemId: null,
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      assetCode: "ONELINE_REQUIRED",
      index: 0,
    });
    expect(mocks.replaceAssets).not.toHaveBeenCalled();
  });

  it("내 기록이 아니거나 계획 상태 기록이면 404 RECORD_NOT_FOUND 이다", async () => {
    mocks.loadRecordsByIds.mockResolvedValue([]);
    const res = await post({
      sessionId: SID,
      items: [{ kind: "record", activityRecordId: "r1" }],
      planItemId: null,
    });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "RECORD_NOT_FOUND" });
    expect(mocks.loadRecordsByIds).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      ["r1"],
    );
  });

  it("성공하면 자산을 통째로 바꾸고 응답 계약을 지킨다(ok 필드 없음)", async () => {
    mocks.replaceAssets.mockResolvedValue([
      {
        id: "a1",
        kind: "oneline",
        reliability: "C",
        position: 0,
        activity_record_id: null,
        interview_answers: null,
        gaps: null,
        oneline_text: "세포 분열 주제",
      },
    ]);
    const res = await post({
      sessionId: SID,
      items: [ONELINE],
      planItemId: null,
    });
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(res.body as object)).not.toContain("ok");
    expect(assetsResponse.safeParse(res.body).success).toBe(true);
    expect(res.body).toMatchObject({ planItemId: null });
    expect(mocks.replaceAssets).toHaveBeenCalledWith(
      expect.anything(),
      "u1",
      SID,
      [
        expect.objectContaining({
          kind: "oneline",
          reliability: "C",
          position: 0,
        }),
      ],
    );
  });
});

describe("inquiry/assets 읽기 시작 순서", () => {
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  };

  it("기록 읽기가 끝나기 전에 과제 읽기를 시작한다", async () => {
    const records = deferred<unknown[]>();
    mocks.loadRecordsByIds.mockReturnValue(records.promise);
    mocks.loadPlanItem.mockResolvedValue({
      program: "deep",
      status: "pending",
    });
    const pending = post({
      sessionId: SID,
      items: [{ kind: "record", activityRecordId: "r1" }],
      planItemId: "p1",
    });
    await vi.waitFor(() => expect(mocks.loadPlanItem).toHaveBeenCalled());
    expect(mocks.loadRecordsByIds).toHaveBeenCalledTimes(1);
    records.resolve([]);
    const res = await pending;
    // 기록이 없으면 과제 판정보다 RECORD_NOT_FOUND 가 먼저다.
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "RECORD_NOT_FOUND" });
  });

  it("과제 읽기가 실패해도 기록이 없으면 응답은 RECORD_NOT_FOUND 이다", async () => {
    mocks.loadRecordsByIds.mockResolvedValue([]);
    mocks.loadPlanItem.mockRejectedValue(new Error("db down"));
    const res = await post({
      sessionId: SID,
      items: [{ kind: "record", activityRecordId: "r1" }],
      planItemId: "p1",
    });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "RECORD_NOT_FOUND" });
  });
});
