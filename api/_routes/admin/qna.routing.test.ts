// /api/admin/qna 경로 표 검증. 글자 그대로인 경로(/assignees, /export)가 /posts/:id 계열에 가로채이지 않고, 경로마다 허용 메서드 밖은 405 Allow 다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute, createAdminFake } from "#api/_lib/adminRoute.testkit.js";
import { createQnaStore, qnaTables } from "#api/_lib/qna/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const ID = "40000000-0000-4000-8000-000000000000";

beforeEach(() => {
  kit.admin = createAdminFake({
    permissions: [{ resource_key: "qnaPosts", level: "edit" }],
    tables: qnaTables(createQnaStore()),
  });
});

describe("/api/admin/qna 경로 표", () => {
  test.each([
    ["/api/admin/qna/assignees", "GET, HEAD"],
    ["/api/admin/qna/alert-recipients", "GET, HEAD, PUT"],
    ["/api/admin/qna/export", "GET, HEAD"],
    ["/api/admin/qna/posts", "GET, HEAD"],
    [`/api/admin/qna/posts/${ID}`, "GET, HEAD"],
    [`/api/admin/qna/posts/${ID}/attachments/${ID}`, "GET, HEAD"],
    [`/api/admin/qna/posts/${ID}/answer`, "POST"],
    [`/api/admin/qna/posts/${ID}/status`, "PATCH"],
    [`/api/admin/qna/posts/${ID}/memo`, "PATCH"],
    [`/api/admin/qna/posts/${ID}/assignee`, "PATCH"],
    [`/api/admin/qna/posts/${ID}/hide`, "POST"],
    [`/api/admin/qna/posts/${ID}/unhide`, "POST"],
    [`/api/admin/qna/posts/${ID}/redact`, "POST"],
  ])("%s 는 허용 밖 메서드에 405 와 Allow 를 준다", async (path, allow) => {
    const r = await callRoute({ app, path }, { method: "DELETE" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe(allow);
  });

  test("/assignees 는 글 id 로 읽히지 않아 400 이 아니라 목록을 준다", async () => {
    const r = await callRoute({ app, path: "/api/admin/qna/assignees" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
  });
});
