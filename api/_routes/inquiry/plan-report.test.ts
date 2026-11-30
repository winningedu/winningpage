// 설계 리포트 라우트의 성장설계 수신값 조건과 오류 응답 테스트(Hono 라우트를 루트 앱으로 부른다).
// 세션의 growth_report_id 가 비어 있어도 완료 회차가 있으면 수신값이 프롬프트 입력에 들어가야 한다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "../../_lib/adminRoute.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";
const TID = "223e4567-e89b-12d3-a456-426614174000";

const mocks = vi.hoisted(() => ({
  loadHandoffView: vi.fn(),
  loadSession: vi.fn(),
  buildDesignInputSpy: vi.fn(),
  runGeneration: vi.fn(),
  generationErrorOf: vi.fn(),
  consumeCredit: vi.fn(),
  loadLatestRoundTopics: vi.fn(),
  loadAssetViews: vi.fn(),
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
vi.mock("../../_lib/ai/gemini.js", () => ({ callStructured: vi.fn() }));
vi.mock("../../_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("../../_lib/inquiry/compose.js")>()),
  loadAssetViews: mocks.loadAssetViews,
  loadHandoffView: mocks.loadHandoffView,
  loadSessionParts: vi.fn(),
}));
vi.mock("../../_lib/inquiry/db.js", () => ({
  loadDesignReport: vi.fn(),
  loadLatestRoundTopics: mocks.loadLatestRoundTopics,
  loadPlanItem: vi.fn(),
  loadRecordsByIds: vi.fn(async () => []),
  loadSession: mocks.loadSession,
  loadTopic: vi.fn(),
}));
vi.mock("../../_lib/inquiry/generate.js", () => ({
  generationErrorOf: mocks.generationErrorOf,
  retryNotesFor: vi.fn(),
  runGeneration: mocks.runGeneration,
}));
vi.mock("../../_lib/inquiry/generateDb.js", () => ({
  consumeCredit: mocks.consumeCredit,
  markSessionInProgress: vi.fn(),
  saveDesign: vi.fn(),
}));
vi.mock("../../_lib/inquiry/views.js", async (importActual) => {
  const actual =
    await importActual<typeof import("../../_lib/inquiry/views.js")>();
  return { ...actual, toTopicView: (row: unknown) => row };
});
vi.mock("../../_lib/inquiry/designFlow.js", async (importActual) => {
  const actual =
    await importActual<typeof import("../../_lib/inquiry/designFlow.js")>();
  return {
    ...actual,
    buildDesignInput: (...a: unknown[]) => {
      mocks.buildDesignInputSpy(...a);
      return { primaryAsset: { reliability: "A" } };
    },
    designValidator: vi.fn(),
  };
});
vi.mock("../../_lib/inquiry/prompts.js", () => ({
  buildDesignPrompt: vi.fn(() => "prompt"),
}));

import { app } from "../app.js";

const route = { app, path: "/api/inquiry/plan-report" };

const sessionRow = {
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
};

const HANDOFF = { marker: "handoff" };

const run = (body: unknown = { sessionId: SID, topicId: TID }) =>
  callRoute(route, { method: "POST", body });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.loadSession.mockResolvedValue(sessionRow);
  mocks.loadLatestRoundTopics.mockResolvedValue([{ id: TID }]);
  mocks.loadAssetViews.mockResolvedValue([]);
  mocks.runGeneration.mockResolvedValue({ kind: "validation_failed" });
  mocks.generationErrorOf.mockReturnValue({
    status: 422,
    code: "GENERATION_VALIDATION_FAILED",
    message: "m",
    extra: { attempts: 1, terminal: false },
  });
});

describe("plan-report 성장설계 수신값", () => {
  it("세션 growth_report_id 가 null 이어도 완료 회차가 있으면 수신값이 입력에 들어간다", async () => {
    mocks.loadHandoffView.mockResolvedValue(HANDOFF);
    await run();
    expect(mocks.loadHandoffView).toHaveBeenCalledTimes(1);
    expect(mocks.buildDesignInputSpy).toHaveBeenCalledWith(
      expect.objectContaining({ handoff: HANDOFF }),
    );
  });

  it("완료 회차가 없으면 수신값 없이 진행한다", async () => {
    mocks.loadHandoffView.mockResolvedValue(null);
    await run();
    expect(mocks.buildDesignInputSpy).toHaveBeenCalledWith(
      expect.objectContaining({ handoff: null }),
    );
  });
});

describe("plan-report 오류 응답", () => {
  it("본문이 올바르지 않으면 400 INVALID_BODY 이다", async () => {
    const res = await run({ sessionId: SID });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      detail: "topicId 가 올바르지 않아요.",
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

  it("모델 실패는 problem 의 code 와 확장 멤버(attempts, terminal)로 내린다", async () => {
    mocks.loadHandoffView.mockResolvedValue(null);
    const res = await run();
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      status: 422,
      code: "GENERATION_VALIDATION_FAILED",
      detail: "m",
      attempts: 1,
      terminal: false,
    });
    expect(Object.keys(res.body as object)).not.toContain("ok");
  });

  it("POST 가 아니면 405 와 Allow 를 준다", async () => {
    const res = await callRoute(route, { method: "GET" });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });
});

describe("plan-report 읽기 시작 순서", () => {
  it("세션 읽기가 끝나기 전에 최신 주제와 자산 읽기를 시작한다", async () => {
    let release!: () => void;
    mocks.loadSession.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve(null);
      }),
    );
    const pending = run();
    await vi.waitFor(() => expect(mocks.loadAssetViews).toHaveBeenCalled());
    expect(mocks.loadLatestRoundTopics).toHaveBeenCalledTimes(1);
    release();
    expect((await pending).status).toBe(404);
  });

  it("세션이 없으면 다른 읽기가 실패해도 응답은 SESSION_NOT_FOUND 이다", async () => {
    mocks.loadSession.mockResolvedValue(null);
    mocks.loadLatestRoundTopics.mockRejectedValue(new Error("topics down"));
    mocks.loadAssetViews.mockRejectedValue(new Error("assets down"));
    const res = await run();
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "SESSION_NOT_FOUND" });
  });
});
