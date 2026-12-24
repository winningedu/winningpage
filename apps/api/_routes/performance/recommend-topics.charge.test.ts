import { afterEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import { rowsDb, SESSION_ID } from "#api/_lib/performance/route.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));
vi.mock("#api/_lib/ai/gemini.js", async (original) => ({
  ...(await original<object>()),
  generateWithRetry: async () => {
    const keys = [
      "title",
      "selection_basis",
      "core_content",
      "previous_link",
      "cross_subject",
      "score_strength",
      "deepening",
    ];
    const topic = Object.fromEntries(keys.map((key) => [key, "내용"]));
    return {
      text: JSON.stringify({ topics: [topic, topic, topic] }),
      candidates: [{ finishReason: "STOP" }],
    };
  },
}));
vi.mock("#api/_lib/performance/knowledge.js", async (original) => ({
  ...(await original<object>()),
  loadDynamicAssessmentKnowledge: async () => ({ text: "" }),
  loadRelevantStudentSessions: async () => [],
  formatRelevantStudentSessionsForPrompt: () => "",
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/performance/recommend-topics" };

const sessionRow = {
  id: SESSION_ID,
  profile_id: "me",
  grade_label: "고1",
  semester: "1학기",
  subject_group: "과학",
  subject: "물리",
  career_goal: "연구원",
  guide_input_mode: "manual",
  guide_freetext: "안내문 내용",
  guide_json: null,
};

const CONSUME = {
  personal: "consume_performance_credit",
  tenant: "fn_consume_tenant_usage",
} as const;

/** 차감한 곳(recorded)과 지금 기간(inPeriod)을 정한 가짜. 부른 rpc 이름을 모은다. */
function chargeDb(inPeriod: boolean, recorded?: "personal" | "tenant") {
  const called: string[] = [];
  const answers: Record<string, unknown> = {
    fn_premium_in_period: inPeriod,
    fn_program_access_state: [
      { allowed: true, program_key: "suhaeng", reason: null, expires_at: null },
    ],
    fn_tenant_usage_state: [{ allowed: true, deny_reason: null }],
    fn_consume_tenant_usage: "already_consumed",
    consume_performance_credit: { status: "already_charged" },
  };
  const db = {
    ...rowsDb({
      performance_sessions: [sessionRow],
      performance_credit_ledger:
        recorded === "personal" ? [{ session_id: SESSION_ID }] : [],
      tenant_usage_events:
        recorded === "tenant" ? [{ source_id: SESSION_ID }] : [],
    }),
    rpc: async (name: string) => {
      called.push(name);
      return { data: answers[name] ?? null, error: null };
    },
  };
  return { db, called };
}

afterEach(() => vi.unstubAllEnvs());

describe("recommend-topics 의 차감 지점", () => {
  test.each([
    ["위닝 일반 회원은 개인 이용권에서 센다", false, undefined, "personal"],
    [
      "프리미엄 기간 안의 새 세션은 기관 한도에서 센다",
      true,
      undefined,
      "tenant",
    ],
    [
      "프리미엄 기간 안에서도 개인으로 센 세션은 개인을 따른다",
      true,
      "personal",
      "personal",
    ],
    [
      "프리미엄 기간 밖에서도 기관으로 센 세션은 기관을 따른다",
      false,
      "tenant",
      "tenant",
    ],
  ] as const)("%s", async (_name, inPeriod, recorded, charged) => {
    vi.stubEnv("SITE", "winning");
    const { db, called } = chargeDb(inPeriod, recorded);
    state.db = db;

    await callRoute(route, { method: "POST", body: { sessionId: SESSION_ID } });

    expect(
      called.filter((name) => Object.values(CONSUME).includes(name as never)),
    ).toEqual([CONSUME[charged]]);
  });

  test("스쿨멘토는 기간을 읽지 않고 기관 한도에서 센다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    const { db, called } = chargeDb(false);
    state.db = db;

    await callRoute(route, { method: "POST", body: { sessionId: SESSION_ID } });

    expect(
      called.filter((name) => Object.values(CONSUME).includes(name as never)),
    ).toEqual([CONSUME.tenant]);
    expect(called).not.toContain("fn_premium_in_period");
  });

  test("만든 라운드 재요청은 쓰지 않는 차감 장부 읽기를 기다리지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    const { db } = chargeDb(false);
    const from = db.from;
    // 끝나지 않는 조회. 어떤 필터를 걸어도 자신을 돌려주고 await 는 풀리지 않는다.
    const hanging: unknown = new Proxy(
      {},
      {
        get: (_target, key) => (key === "then" ? () => {} : () => hanging),
      },
    );
    db.from = ((table: string) => {
      if (table === "tenant_usage_events") return hanging;
      if (table === "performance_topics")
        return rowsDb({
          performance_topics: [{ session_id: SESSION_ID, round: 1, idx: 0 }],
        }).from(table);
      return from(table);
    }) as typeof db.from;
    state.db = db;

    const res = await callRoute(route, {
      method: "POST",
      body: { sessionId: SESSION_ID, round: 1 },
    });

    expect(res.body).toMatchObject({ reused: true, charged: false });
  });

  test("판정을 못 읽으면 5xx 이고 차감하지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    const { db, called } = chargeDb(false);
    const rpc = db.rpc;
    db.rpc = async (name: string) =>
      name === "fn_premium_in_period"
        ? { data: null, error: { message: "끊김" } as never }
        : rpc(name);
    state.db = db;

    const res = await callRoute(route, {
      method: "POST",
      body: { sessionId: SESSION_ID },
    });

    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(
      called.filter((name) => Object.values(CONSUME).includes(name as never)),
    ).toEqual([]);
  });
});
