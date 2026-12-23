// POST /api/growth/report: Hono 라우트를 루트 앱으로 부른다. 회차 읽기와 단계 진행(advanceStep)은 가짜로 바꿔 결과별 응답 매핑을 본다.

import { stepResponseSchema } from "@winning/shared/growth/report.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute, createAdminFake } from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  row: null as unknown,
  outcome: null as unknown,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/ai/gemini.js", () => ({ callStructured: vi.fn() }));

vi.mock("#api/_lib/growth/report/reportDb.js", () => ({
  loadReportRow: async () => kit.row,
}));

vi.mock("#api/_lib/growth/report/advance.js", () => ({
  advanceStep: async () => {
    if (kit.outcome instanceof Error) throw kit.outcome;
    return kit.outcome;
  },
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/growth/report" };
const REPORT_ID = "123e4567-e89b-12d3-a456-426614174000";
const body = { reportId: REPORT_ID, step: 2 };

const state = {
  steps: {
    1: { status: "ok", attempts: 1 },
    2: { status: "failed", attempts: 3 },
  },
};

beforeEach(() => {
  kit.admin = createAdminFake({ permissions: [] });
  kit.row = { id: REPORT_ID };
  kit.outcome = { kind: "ok", state };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/growth/report", () => {
  test("단계가 끝나면 ok 필드 없이 진행 요약을 주고 계약 스키마로 읽힌다", async () => {
    kit.outcome = { kind: "ok", state, charged: true };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).not.toHaveProperty("ok");
    const parsed = stepResponseSchema.parse(r.body);
    expect(parsed).toMatchObject({
      reportId: REPORT_ID,
      step: 2,
      result: "ok",
      charged: true,
    });
    expect(parsed.progress).toHaveLength(8);
  });

  test("이미 성공한 단계는 result done 이다", async () => {
    kit.outcome = { kind: "done", state };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ result: "done" });
  });

  test("본문 모양이 틀리면 400 VALIDATION_FAILED", async () => {
    for (const bad of [
      { reportId: "abc", step: 1 },
      { reportId: REPORT_ID, step: 0 },
      { reportId: REPORT_ID, step: 9 },
      { reportId: REPORT_ID, step: 1.5 },
      { reportId: REPORT_ID, step: "2" },
    ]) {
      const r = await callRoute(route, { method: "POST", body: bad });
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    }
  });

  test("회차가 없으면 404 REPORT_NOT_FOUND", async () => {
    kit.row = null;
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "REPORT_NOT_FOUND" });
  });

  test("선점 거절은 상태, 코드와 progress, terminal 을 싣는다", async () => {
    kit.outcome = {
      kind: "claim_error",
      claim: { kind: "running" },
      state,
      terminal: true,
    };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "STEP_RUNNING", terminal: true });
    expect((r.body as { progress: unknown[] }).progress).toHaveLength(8);
  });

  test("이용권이 없으면 403 NO_ENTITLEMENT 과 tenantReason", async () => {
    kit.outcome = { kind: "no_entitlement", tenantReason: "month_cap" };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "NO_ENTITLEMENT",
      tenantReason: "month_cap",
    });
  });

  test.each([
    [{ kind: "context_error" }, 500, "CONTEXT_ERROR"],
    [{ kind: "not_ready" }, 409, "REPORT_NOT_READY"],
    [{ kind: "superseded" }, 409, "STEP_SUPERSEDED"],
  ])("진행 결과 %j 는 %i %s", async (outcome, status, code) => {
    kit.outcome = outcome;
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(status);
    expect(r.body).toMatchObject({ code });
  });

  test("모델 검증 실패는 attempts, issues, progress 를 싣는다", async () => {
    kit.outcome = {
      kind: "failure",
      failure: "validation",
      state,
      issues: [{ code: "a", message: "b" }],
      terminal: false,
      repeated: false,
    };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({
      code: "STEP_VALIDATION_FAILED",
      attempts: 3,
      issues: [{ code: "a", message: "b" }],
    });
  });

  test("같은 검증 실패가 반복되면 422 STEP_REPEATED_FAILURE 와 terminal", async () => {
    kit.outcome = {
      kind: "failure",
      failure: "validation",
      state,
      issues: [],
      terminal: true,
      repeated: true,
    };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({
      code: "STEP_REPEATED_FAILURE",
      terminal: true,
    });
    expect(r.body).not.toHaveProperty("issues");
  });

  test("종결 실패는 terminal 과 issues 를 싣고 attempts 는 싣지 않는다", async () => {
    kit.outcome = {
      kind: "failure",
      failure: "fatal",
      state,
      issues: [],
      terminal: true,
      repeated: false,
    };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "STEP_FATAL", terminal: true });
    expect(r.body).not.toHaveProperty("attempts");
  });

  test("미처리 예외는 500 problem 이다", async () => {
    kit.outcome = new Error("boom");
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({
      detail: "성장설계 리포트 생성에 실패했습니다.",
    });
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const r = await callRoute(route, { method: "GET" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("POST");
  });
});
