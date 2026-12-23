// GET /api/admin/qna/assignees 계약 검증. 활성 본사 관리자(admin_members 상태 active)의 id 와 이름만 준다.
// 같은 하위 앱의 /posts/:id 보다 먼저 등록돼 경로가 서로 가로채지 않는다(검토 15 N13).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "#api/_lib/adminRoute.testkit.js";
import {
  createQnaStore,
  type QnaStore,
  qnaTables,
} from "#api/_lib/qna/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { adminAssigneesSchema } from "@winning/shared/qna/admin.js";
import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/qna/assignees" };

let store: QnaStore;

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

beforeEach(() => {
  store = createQnaStore({
    admin_member_directory: [
      { profile_id: "a1", member_name: "김본사", status: "active" },
      { profile_id: "a2", member_name: "이정지", status: "suspended" },
      { profile_id: "a3", member_name: "최초대", status: "invited" },
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/qna/assignees", () => {
  test("권한이 없으면 403 이고 관리자 목록을 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await callRoute(route);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "admin_member_directory",
    );
  });

  test("view 권한이면 활성 본사 관리자의 id 와 이름만 준다", async () => {
    setup("view");
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    expect(adminAssigneesSchema.parse(r.body)).toEqual({
      items: [{ id: "a1", name: "김본사" }],
    });
  });

  test("GET 만 받고 다른 메서드는 405 Allow 를 단다", async () => {
    setup("edit");
    const r = await callRoute(route, { method: "POST", body: {} });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("GET, HEAD");
  });
});
