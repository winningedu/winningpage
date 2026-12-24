// 주제 추천 라우트의 성장설계 수신값 조건, 이용 게이트와 오류 응답 테스트(Hono 라우트를 루트 앱으로 부른다).
// 세션의 growth_report_id 가 비어 있어도 완료 회차가 있으면 수신값이 프롬프트 입력에 들어가야 한다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import { nonPremiumDb, usageDb } from "#api/_lib/fakeSupabase.testkit.js";

const SID = "123e4567-e89b-12d3-a456-426614174000";

const usage = vi.hoisted(() => ({ db: null as object | null }));
const mocks = vi.hoisted(() => ({
  loadHandoffView: vi.fn(),
  loadSession: vi.fn(),
  buildTopicsInputSpy: vi.fn(),
  runGeneration: vi.fn(),
  readInquiryAccess: vi.fn(),
  generationErrorOf: vi.fn(),
  loadAssetViews: vi.fn(),
  loadAllTopics: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...(usage.db ?? nonPremiumDb()),
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
    },
  }),
}));
vi.mock("#api/_lib/ai/gemini.js", () => ({ callStructured: vi.fn() }));
vi.mock("#api/_lib/inquiry/compose.js", async (importActual) => ({
  ...(await importActual<typeof import("#api/_lib/inquiry/compose.js")>()),
  readInquiryAccess: mocks.readInquiryAccess,
  loadAssetViews: mocks.loadAssetViews,
  loadHandoffView: mocks.loadHandoffView,
  loadSessionParts: vi.fn(),
  readInquiryQuota: vi.fn(),
}));
vi.mock("#api/_lib/inquiry/db.js", () => ({
  loadRecordsByIds: vi.fn(async () => []),
  loadSession: mocks.loadSession,
}));
vi.mock("#api/_lib/inquiry/generate.js", () => ({
  generationErrorOf: mocks.generationErrorOf,
  retryNotesFor: vi.fn(),
  runGeneration: mocks.runGeneration,
}));
vi.mock("#api/_lib/inquiry/generateDb.js", () => ({
  consumeCredit: vi.fn(),
  loadAllTopics: mocks.loadAllTopics,
  markSessionInProgress: vi.fn(),
  saveTopicRound: vi.fn(),
}));
vi.mock("#api/_lib/inquiry/recommendFlow.js", async (importActual) => {
  const actual =
    await importActual<typeof import("#api/_lib/inquiry/recommendFlow.js")>();
  return {
    ...actual,
    buildTopicsInput: (...a: unknown[]) => {
      mocks.buildTopicsInputSpy(...a);
      return { assets: [], excludedTitles: [] };
    },
  };
});
vi.mock("#api/_lib/inquiry/prompts.js", () => ({
  buildTopicsPrompt: vi.fn(() => "prompt"),
}));

import { consumeCredit } from "#api/_lib/inquiry/generateDb.js";
import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/inquiry/recommend-topics" };

const sessionRow = {
  id: SID,
  status: "draft",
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

const run = (body: unknown = { sessionId: SID }) =>
  callRoute(route, { method: "POST", body });

beforeEach(() => {
  usage.db = null;
  vi.mocked(consumeCredit).mockClear();
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.loadSession.mockResolvedValue(sessionRow);
  mocks.loadAssetViews.mockResolvedValue([]);
  mocks.loadAllTopics.mockResolvedValue([]);
  mocks.readInquiryAccess.mockResolvedValue({
    allowed: true,
    tenantReason: null,
  });
  mocks.runGeneration.mockResolvedValue({ kind: "validation_failed" });
  mocks.generationErrorOf.mockReturnValue({
    status: 422,
    code: "GENERATION_VALIDATION_FAILED",
    message: "m",
    extra: { attempts: 1, terminal: false },
  });
});

describe("recommend-topics 성장설계 수신값", () => {
  it("세션 growth_report_id 가 null 이어도 완료 회차가 있으면 수신값이 입력에 들어간다", async () => {
    mocks.loadHandoffView.mockResolvedValue(HANDOFF);
    await run();
    expect(mocks.loadHandoffView).toHaveBeenCalledTimes(1);
    expect(mocks.buildTopicsInputSpy).toHaveBeenCalledWith(
      expect.objectContaining({ handoff: HANDOFF }),
    );
  });

  it("완료 회차가 없으면 수신값 없이 진행한다", async () => {
    mocks.loadHandoffView.mockResolvedValue(null);
    await run();
    expect(mocks.buildTopicsInputSpy).toHaveBeenCalledWith(
      expect.objectContaining({ handoff: null }),
    );
  });
});

describe("recommend-topics 이용 게이트", () => {
  it("미차감 세션이 진입 거부되면 403 에 tenantReason 을 싣고 선점하지 않는다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: "outside_period",
    });
    const res = await run();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: "NO_ENTITLEMENT",
      tenantReason: "outside_period",
    });
    expect(mocks.runGeneration).not.toHaveBeenCalled();
  });

  it("위닝 거부는 추가 필드 없이 같은 403 이다", async () => {
    mocks.readInquiryAccess.mockResolvedValue({
      allowed: false,
      tenantReason: null,
    });
    const res = await run();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "NO_ENTITLEMENT" });
    expect(Object.keys(res.body as object)).not.toContain("tenantReason");
  });

  it("이미 차감된 세션은 이용권을 다시 보지 않는다", async () => {
    mocks.loadSession.mockResolvedValue({
      ...sessionRow,
      status: "in_progress",
    });
    await run();
    expect(mocks.readInquiryAccess).not.toHaveBeenCalled();
  });
});

describe("recommend-topics 센 세션의 차감 기준", () => {
  const counted = {
    tenant: {
      inPeriod: false,
      tables: {
        inquiry_sessions: [{ id: SID, profile_id: "u1", ledger_id: null }],
        tenant_usage_events: [
          { profile_id: "u1", source_kind: "inquiry_session", source_id: SID },
        ],
      },
    },
    personal: {
      inPeriod: true,
      tables: {
        inquiry_sessions: [
          {
            id: SID,
            profile_id: "u1",
            ledger_id: "l1",
            ledger_reversed_at: null,
          },
        ],
      },
    },
  };

  it.each(["tenant", "personal"] as const)(
    "draft 로 남은 센 세션은 이용 판정과 차감이 %s 기준이다",
    async (basis) => {
      usage.db = usageDb(counted[basis]);
      mocks.loadHandoffView.mockResolvedValue(null);
      mocks.runGeneration.mockImplementation(async (_db, _user, _sid, spec) => {
        await spec.persist([]).catch(() => {});
        return { kind: "validation_failed" };
      });
      await run();
      expect(mocks.readInquiryAccess).toHaveBeenCalledWith(
        expect.anything(),
        "u1",
        basis,
      );
      expect(consumeCredit).toHaveBeenCalledWith(
        expect.anything(),
        SID,
        "u1",
        basis,
      );
    },
  );
});

describe("recommend-topics 오류 응답", () => {
  it("본문이 올바르지 않으면 400 INVALID_BODY 이다", async () => {
    const res = await run({ sessionId: "x" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_BODY",
      detail: "sessionId 가 올바르지 않아요.",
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

  it("미차감 세션의 모델 실패 문구에는 차감되지 않았다는 안내가 붙고 확장 멤버가 실린다", async () => {
    mocks.loadHandoffView.mockResolvedValue(null);
    const res = await run();
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: "GENERATION_VALIDATION_FAILED",
      detail: "m 이용 횟수는 차감되지 않았어요.",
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

describe("recommend-topics 읽기 시작 순서", () => {
  it("자산 읽기가 끝나기 전에 이전 주제와 수신 읽기를 시작한다", async () => {
    let release!: () => void;
    mocks.loadAssetViews.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve([]);
      }),
    );
    mocks.loadHandoffView.mockResolvedValue(null);
    const pending = run();
    await vi.waitFor(() => expect(mocks.loadAllTopics).toHaveBeenCalled());
    expect(mocks.loadHandoffView).toHaveBeenCalledTimes(1);
    release();
    await pending;
    expect(mocks.buildTopicsInputSpy).toHaveBeenCalledTimes(1);
  });
});
