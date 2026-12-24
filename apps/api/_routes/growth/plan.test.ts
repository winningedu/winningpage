// GET /api/growth/plan: Hono 라우트를 루트 앱으로 부른다. DB 읽기는 planDb 함수를 가짜로 바꾼다.

import { planResponseSchema } from "@winning/shared/growth/plan.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute, createAdminFake } from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  report: null as unknown,
  items: [] as unknown[],
  zone: () => Promise.resolve("Asia/Seoul"),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/growth/plan/planDb.js", () => ({
  loadPlanReport: async () => kit.report,
  loadPlanItems: async () => kit.items,
}));

vi.mock("#api/_lib/growth/memberZone.js", () => ({
  loadMemberTimeZone: () => kit.zone(),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/growth/plan" };
const REPORT_ID = "123e4567-e89b-12d3-a456-426614174000";

const report = {
  id: REPORT_ID,
  profile_id: "admin-1",
  status: "completed",
  track: "고2",
  narrative_theme: "생명과학 탐구",
  grade_subthemes: null,
  stage: "탐색",
  consistency: null,
  axis_scores: null,
  sections: [],
  issued_at: "2026-10-01T00:00:00Z",
};

const item = {
  id: "223e4567-e89b-12d3-a456-426614174000",
  report_id: REPORT_ID,
  profile_id: "admin-1",
  program: "school",
  title: "교과 세특 정리",
  description: null,
  priority: "required",
  axis: "A",
  category: null,
  period: "semester",
  period_label: null,
  deadline: null,
  status: "pending",
  done_source_program: null,
  done_ref_id: null,
  done_at: null,
  carried_from_report_id: null,
  sort_order: 1,
  updated_at: "2026-10-01T00:00:00Z",
};

beforeEach(() => {
  kit.admin = createAdminFake({ permissions: [] });
  kit.report = report;
  kit.items = [item];
  kit.zone = () => Promise.resolve("Asia/Seoul");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/growth/plan", () => {
  test("실행계획을 ok 필드 없이 주고 계약 스키마로 읽힌다", async () => {
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).not.toHaveProperty("ok");
    const parsed = planResponseSchema.parse(r.body);
    expect(parsed.plan.reportId).toBe(REPORT_ID);
    expect(parsed.plan.progress.total).toBe(1);
  });

  test("reportId 형식이 틀리면 400 VALIDATION_FAILED", async () => {
    const r = await callRoute(route, { query: { reportId: "nope" } });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("완료 회차가 없으면 404 PLAN_NOT_FOUND", async () => {
    kit.report = null;
    const r = await callRoute(route);
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({
      code: "PLAN_NOT_FOUND",
      detail: "실행계획을 찾을 수 없어요.",
    });
  });

  test("GET 이 아니면 405 와 Allow", async () => {
    const r = await callRoute(route, { method: "POST" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("GET, HEAD");
  });

  test("미처리 예외는 500 problem 이다", async () => {
    kit.zone = () => Promise.reject(new Error("db down"));
    const r = await callRoute(route);
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ detail: "실행계획을 불러오지 못했습니다." });
  });

  test("회차 없이 시간대 읽기가 먼저 실패해도 404 가 응답이다", async () => {
    kit.report = null;
    kit.zone = () => Promise.reject(new Error("db down"));
    const r = await callRoute(route);
    expect(r.status).toBe(404);
  });
});
