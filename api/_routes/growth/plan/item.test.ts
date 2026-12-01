// PATCH /api/growth/plan/item: Hono 라우트를 루트 앱으로 부른다. DB 읽기와 쓰기는 planDb 함수를 가짜로 바꾼다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { planItemResponseSchema } from "../../../../shared/growth/plan-item.js";
import {
  callRoute,
  createAdminFake,
} from "../../../_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  item: null as unknown,
  reports: {} as Record<string, unknown>,
  latest: null as unknown,
  updated: null as unknown,
  items: [] as unknown[],
  zone: () => Promise.resolve("Asia/Seoul"),
  calls: [] as string[],
}));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("../../../_lib/growth/plan/planDb.js", () => ({
  loadPlanItem: async () => kit.item,
  loadPlanItems: async () => kit.items,
  loadPlanReport: async (_db: unknown, _user: string, id: string | null) => {
    kit.calls.push(id === null ? "latest" : "report");
    return id === null ? kit.latest : (kit.reports[id] ?? null);
  },
  updatePlanItem: async () => kit.updated,
}));

vi.mock("../../../_lib/growth/memberZone.js", () => ({
  loadMemberTimeZone: () => {
    kit.calls.push("zone");
    return kit.zone();
  },
}));

import { app } from "../../app.js";

const route = { app, path: "/api/growth/plan/item" };
const REPORT_ID = "123e4567-e89b-12d3-a456-426614174000";
const ITEM_ID = "223e4567-e89b-12d3-a456-426614174000";

const report = {
  id: REPORT_ID,
  profile_id: "admin-1",
  status: "completed",
  track: "고2",
  narrative_theme: null,
  grade_subthemes: null,
  stage: null,
  consistency: null,
  axis_scores: null,
  sections: [],
  issued_at: "2026-10-01T00:00:00Z",
};

const row = {
  id: ITEM_ID,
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

const check = { itemId: ITEM_ID, action: "check", done: true };

beforeEach(() => {
  kit.admin = createAdminFake({ permissions: [] });
  kit.item = row;
  kit.reports = { [REPORT_ID]: report };
  kit.latest = report;
  kit.updated = { ...row, status: "done", done_source_program: "manual" };
  kit.items = [{ ...row, status: "done" }];
  kit.zone = () => Promise.resolve("Asia/Seoul");
  kit.calls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("PATCH /api/growth/plan/item", () => {
  test("체크하면 ok 필드 없이 changed true 를 주고 계약 스키마로 읽힌다", async () => {
    const r = await callRoute(route, { method: "PATCH", body: check });
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).not.toHaveProperty("ok");
    const parsed = planItemResponseSchema.parse(r.body);
    expect(parsed.changed).toBe(true);
  });

  test("이미 같은 상태면 changed false 와 reason 을 준다", async () => {
    kit.item = { ...row, status: "done", done_source_program: "manual" };
    const r = await callRoute(route, { method: "PATCH", body: check });
    expect(r.status).toBe(200);
    expect(planItemResponseSchema.parse(r.body)).toMatchObject({
      changed: false,
      reason: "already_done",
    });
  });

  test("program-done 같은 허용되지 않는 액션은 400 VALIDATION_FAILED", async () => {
    const r = await callRoute(route, {
      method: "PATCH",
      body: {
        itemId: ITEM_ID,
        action: "program-done",
        program: "self",
        refId: ITEM_ID,
      },
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("없는 항목은 404 ITEM_NOT_FOUND", async () => {
    kit.item = null;
    const r = await callRoute(route, { method: "PATCH", body: check });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "ITEM_NOT_FOUND" });
  });

  test("완료 회차가 아니면 409 REPORT_NOT_COMPLETED", async () => {
    kit.reports = {};
    const r = await callRoute(route, { method: "PATCH", body: check });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REPORT_NOT_COMPLETED" });
  });

  test("최신 회차가 아니면 409 REPORT_NOT_LATEST", async () => {
    kit.latest = { ...report, id: "323e4567-e89b-12d3-a456-426614174000" };
    const r = await callRoute(route, { method: "PATCH", body: check });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REPORT_NOT_LATEST" });
  });

  test("낙관적 잠금 경쟁이면 409 CONFLICT", async () => {
    kit.updated = null;
    const r = await callRoute(route, { method: "PATCH", body: check });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "CONFLICT" });
  });

  test("세 읽기를 함께 시작하고, 시간대 읽기가 실패해도 앞선 409 가 응답이다", async () => {
    kit.reports = {};
    kit.zone = () => Promise.reject(new Error("db down"));
    const r = await callRoute(route, { method: "PATCH", body: check });
    expect(kit.calls).toEqual(["report", "latest", "zone"]);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REPORT_NOT_COMPLETED" });
  });

  test("PATCH 가 아니면 405 와 Allow", async () => {
    const r = await callRoute(route, { method: "POST", body: check });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("PATCH");
  });
});
