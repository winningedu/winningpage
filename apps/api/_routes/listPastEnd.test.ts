// 끝을 넘은 쪽: PostgREST 범위 오류(PGRST103)는 500 이 아니라 빈 목록과 실제 건수다.
import { beforeEach, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createAdminFake,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const pastEnd: Respond = (query) =>
  argsOf(query, "range")?.[0] === 0
    ? { data: [], error: null, count: 3 }
    : {
        data: null,
        error: { code: "PGRST103", message: "range" },
        count: null,
      };

async function expectEmptyPage(
  path: string,
  permission: string,
  table: string,
  query: Record<string, string> = {},
) {
  kit.admin = createAdminFake({
    permissions: [{ resource_key: permission, level: "view" }],
    tables: { [table]: pastEnd },
  });
  const r = await callRoute(
    { app, path },
    {
      query: { ...query, page: "999" },
      headers: { "x-time-zone": "Asia/Seoul" },
    },
  );
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ items: [], total: 3 });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

test("관리자 문의 목록", async () => {
  await expectEmptyPage("/api/admin/qna/posts", "qnaPosts", "qna_posts");
});

test("AI 호출 목록", async () => {
  await expectEmptyPage(
    "/api/admin/ai-telemetry",
    "aiTelemetry",
    "ai_model_calls",
    { view: "calls" },
  );
});

test("목표 학생 목록", async () => {
  await expectEmptyPage(
    "/api/goal/admin/students",
    "goalStudents",
    "goal_student_state",
  );
});

test("자기평가서 세션 목록", async () => {
  await expectEmptyPage(
    "/api/admin/selfeval-sessions",
    "selfevalSessions",
    "selfeval_sessions",
  );
});

test("성장설계 회차 목록", async () => {
  await expectEmptyPage(
    "/api/admin/growth-reports",
    "growthReports",
    "growth_reports",
  );
});
