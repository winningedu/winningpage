// GET, POST /api/growth/survey: Hono 라우트를 루트 앱으로 부른다.
// 이용권, 목표관리 행, 시간대는 모듈을 가짜로 바꾸고 나머지 읽기는 호출을 기록하는 가짜 DB 로 받는다.

import {
  surveyBootstrapResponseSchema,
  surveySaveResponseSchema,
} from "@winning/shared/growth/survey.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  type Query,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  order: [] as string[],
  entitlement: {
    hasAccess: true,
    quotaTotal: 3,
    quotaRemaining: 2,
    planEndsAt: null,
    planLabel: null,
  } as Record<string, unknown>,
  settingMissing: false,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/growth/intake/entitlement.js", () => ({
  readEntitlement: async () => {
    kit.order.push("entitlement");
    return kit.entitlement;
  },
}));

vi.mock("#api/_lib/goal/repo.js", () => ({
  fetchStudentRow: async () => {
    kit.order.push("goal");
    return null;
  },
}));

vi.mock("#api/_lib/growth/memberZone.js", () => ({
  loadMemberTimeZone: async () => {
    kit.order.push("zone");
    return "Asia/Seoul";
  },
}));

import { GrowthSettingError } from "#api/_lib/growth/intake/appSettings.js";
import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/growth/survey" };
const REPORT_ID = "123e4567-e89b-12d3-a456-426614174000";

let reports: unknown[] = [];
let rpcData: unknown = { q1: "답" };
let inserted: unknown = null;

function table(name: string, respond: (query: Query) => Result) {
  return (query: Query) => {
    kit.order.push(name);
    return respond(query);
  };
}

const openRow = {
  id: REPORT_ID,
  status: "draft",
  current_step: 0,
  track: null,
  step_state: {},
  survey_answers: { q1: "답" },
  activity_ids: [],
  grade_inputs: null,
  ledger_id: null,
  ledger_reversed_at: null,
  model_attempt_count: 0,
  issued_at: null,
  last_activity_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
};

beforeEach(() => {
  kit.order = [];
  kit.entitlement = {
    hasAccess: true,
    quotaTotal: 3,
    quotaRemaining: 2,
    planEndsAt: null,
    planLabel: null,
  };
  reports = [];
  rpcData = { q1: "답" };
  inserted = { id: REPORT_ID, survey_answers: { q1: "답" } };
  kit.settingMissing = false;
  kit.admin = createAdminFake({
    permissions: [],
    tables: {
      app_settings: table("settings", () =>
        kit.settingMissing
          ? { data: null, error: null }
          : { data: { value: { enough: 5 } }, error: null },
      ),
      student_profiles: table("profile", () => ({ data: null, error: null })),
      growth_reports: table("reports", (query) =>
        query.calls.some((c) => c.method === "insert")
          ? { data: inserted, error: null }
          : { data: reports, error: null },
      ),
      diagnosis_reports: table("diagnosis", () => ({
        data: null,
        error: null,
      })),
      activity_records: table("activities", () => ({ data: [], error: null })),
      growth_profiles: table("growth", () => ({ data: null, error: null })),
    },
    rpcs: {
      fn_growth_merge_survey_answers: () => ({ data: rpcData, error: null }),
    },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/growth/survey", () => {
  test("시작 데이터를 ok 필드 없이 주고 계약 스키마로 읽힌다", async () => {
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).not.toHaveProperty("ok");
    const parsed = surveyBootstrapResponseSchema.parse(r.body);
    expect(parsed.openReport).toBeNull();
    expect(parsed.entitlement.hasAccess).toBe(true);
  });

  test("설정 읽기, 이용권, 본인 행 읽기를 모두 함께 시작한다", async () => {
    await callRoute(route);
    expect(new Set(kit.order)).toEqual(
      new Set([
        "settings",
        "entitlement",
        "profile",
        "reports",
        "diagnosis",
        "activities",
        "growth",
        "goal",
        "zone",
      ]),
    );
  });

  test("설정이 없으면 500 SETTING_MISSING", async () => {
    kit.settingMissing = true;
    vi.spyOn(
      await import("#api/_lib/growth/intake/appSettings.js"),
      "readGrowthSetting",
    ).mockRejectedValue(new GrowthSettingError("missing"));
    const r = await callRoute(route);
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({
      code: "SETTING_MISSING",
      detail: "성장설계 설정을 읽지 못했습니다.",
    });
  });

  test("HEAD 는 일을 하기 전에 405 로 막는다", async () => {
    const r = await callRoute(route, { method: "HEAD" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("GET, POST");
    expect(kit.order).toEqual([]);
  });

  test("PUT 은 405 와 Allow", async () => {
    const r = await callRoute(route, { method: "PUT" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("GET, POST");
  });
});

describe("POST /api/growth/survey", () => {
  test("미완 회차에 병합하고 ok 필드 없이 저장 요약을 준다", async () => {
    reports = [openRow];
    const r = await callRoute(route, {
      method: "POST",
      body: { answers: { q1: "답" } },
    });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    const parsed = surveySaveResponseSchema.parse(r.body);
    expect(parsed.reportId).toBe(REPORT_ID);
  });

  test("미완 회차가 없으면 이용권을 보고 새 회차를 만든다", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: { answers: { q1: "답" } },
    });
    expect(r.status).toBe(200);
    expect(kit.order).toContain("entitlement");
  });

  test("이용권이 없으면 403 NO_ENTITLEMENT", async () => {
    kit.entitlement = { ...kit.entitlement, hasAccess: false };
    const r = await callRoute(route, {
      method: "POST",
      body: { answers: { q1: "답" } },
    });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "NO_ENTITLEMENT" });
  });

  test("닫힌 회차 id 를 지정하면 409 REPORT_NOT_OPEN", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: { reportId: REPORT_ID, answers: { q1: "답" } },
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REPORT_NOT_OPEN" });
  });

  test("생성이 시작된 회차는 409 REPORT_LOCKED", async () => {
    reports = [{ ...openRow, current_step: 2 }];
    const r = await callRoute(route, {
      method: "POST",
      body: { answers: { q1: "답" } },
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REPORT_LOCKED" });
  });

  test("RPC 가 잠금으로 거절하면 409 REPORT_LOCKED", async () => {
    reports = [openRow];
    rpcData = null;
    const r = await callRoute(route, {
      method: "POST",
      body: { answers: { q1: "답" } },
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REPORT_LOCKED" });
  });

  test("answers 형식이 틀리면 400 VALIDATION_FAILED", async () => {
    const r = await callRoute(route, { method: "POST", body: { answers: 1 } });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("문항 값 규칙을 어기면 400 INVALID_BODY 와 사유", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: { answers: { q3: "없는 선택지" } },
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "INVALID_BODY" });
    expect((r.body as { detail: string }).detail).toContain("q3");
  });
});
