// 끝을 넘은 쪽: PostgREST 범위 오류(PGRST103)는 500 이 아니라 빈 목록과 실제 건수다.
import { expect, test, vi } from "vitest";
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

test.each([
  ["/api/admin/qna/posts", "qnaPosts", "qna_posts"],
  ["/api/goal/admin/students", "goalStudents", "goal_student_state"],
  ["/api/admin/selfeval-sessions", "selfevalSessions", "selfeval_sessions"],
  ["/api/admin/growth-reports", "growthReports", "growth_reports"],
  ["/api/admin/inquiry-sessions", "inquirySessions", "inquiry_sessions"],
])("%s 의 끝을 넘은 쪽", async (path, permission, table) => {
  kit.admin = createAdminFake({
    permissions: [{ resource_key: permission, level: "view" }],
    tables: { [table]: pastEnd },
  });
  const r = await callRoute({ app, path }, { query: { page: "999" } });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ items: [], total: 3 });
});
