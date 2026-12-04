// POST /api/admin/qna/posts/:id/hide, /unhide, /redact 와 쓰기 공통 오류 계약 검증.
// 숨김은 처음 숨긴 사람을 남기고, 가리기는 처음 원문을 한 번만 남긴다. DB check 위반(23514)은 400, 그 밖의 DB 오류는 글 내용 없이 500 이다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "../../_lib/adminRoute.testkit.js";
import {
  createQnaStore,
  postRow,
  type QnaStore,
  qnaTables,
} from "../../_lib/qna/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "../app.js";

let store: QnaStore;

function setup(level: string | null = "edit", userId = "admin-1") {
  const fake = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  fake.auth.getUser = async () => ({
    data: { user: { id: userId } },
    error: null,
  });
  kit.admin = fake;
  return fake;
}

function post(
  action: string,
  target: { id: unknown; updated_at: unknown },
  body: Record<string, unknown> = {},
) {
  return callRoute(
    { app, path: `/api/admin/qna/posts/:id/${action}` },
    {
      method: "POST",
      query: { id: String(target.id) },
      body: { updatedAt: target.updated_at, ...body },
    },
  );
}

const next = (target: { id: unknown }, response: { body: unknown }) => ({
  id: target.id,
  updated_at: (response.body as { updatedAt: string }).updatedAt,
});

beforeEach(() => {
  store = createQnaStore();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/admin/qna/posts/:id/hide, unhide", () => {
  test("숨기면 hidden_at 과 hidden_by 를 쓰고 새 updatedAt 을 준다", async () => {
    const target = postRow();
    store.qna_posts = [target];
    setup();
    const r = await post("hide", target);
    expect(r.status).toBe(200);
    expect(store.qna_posts[0]).toMatchObject({ hidden_by: "admin-1" });
    expect(typeof store.qna_posts[0]?.hidden_at).toBe("string");
  });

  test("이미 숨긴 글을 다른 관리자가 다시 숨기려 하면 409 이고 처음 숨긴 사람이 남는다", async () => {
    const target = postRow();
    store.qna_posts = [target];
    setup("edit", "admin-1");
    const first = await post("hide", target);
    const hiddenAt = store.qna_posts[0]?.hidden_at;

    setup("edit", "admin-2");
    const second = await post("hide", next(target, first));

    expect(second.status).toBe(409);
    expect(problemCode(second.body)).toBe("qna_post_stale");
    expect(store.qna_posts[0]).toMatchObject({
      hidden_by: "admin-1",
      hidden_at: hiddenAt,
    });
  });

  test("숨김 해제는 hidden_at 과 hidden_by 를 비우고, 숨기지 않은 글은 409", async () => {
    const target = postRow();
    store.qna_posts = [target];
    setup();
    const hidden = await post("hide", target);
    const unhidden = await post("unhide", next(target, hidden));
    expect(unhidden.status).toBe(200);
    expect(store.qna_posts[0]).toMatchObject({
      hidden_at: null,
      hidden_by: null,
    });

    const again = await post("unhide", next(target, unhidden));
    expect(again.status).toBe(409);
  });

  test("view 권한은 403, 없는 글은 404", async () => {
    const target = postRow();
    store.qna_posts = [target];
    setup("view");
    expect((await post("hide", target)).status).toBe(403);
    setup();
    const r = await post("hide", {
      id: "40000000-0000-4000-8000-000000000000",
      updated_at: "x",
    });
    expect(r.status).toBe(404);
  });
});

describe("POST /api/admin/qna/posts/:id/redact", () => {
  test("제목과 본문을 가리고 처음 원문을 original 칸에 남긴다", async () => {
    const target = postRow({ title: "홍길동 전화 010", body: "내 번호는 010" });
    store.qna_posts = [target];
    setup();
    const r = await post("redact", target, {
      title: "[가림]",
      body: "[가림] 본문",
    });
    expect(r.status).toBe(200);
    expect(store.qna_posts[0]).toMatchObject({
      title: "[가림]",
      body: "[가림] 본문",
      original_title: "홍길동 전화 010",
      original_body: "내 번호는 010",
      redacted_by: "admin-1",
    });
    expect(typeof store.qna_posts[0]?.redacted_at).toBe("string");
  });

  test("두 번 가려도 처음 원문이 남는다", async () => {
    const target = postRow({ title: "원래 제목", body: "원래 본문" });
    store.qna_posts = [target];
    setup();
    const first = await post("redact", target, {
      title: "가림1",
      body: "가림1 본문",
    });
    const second = await post("redact", next(target, first), {
      title: "가림2",
      body: "가림2 본문",
    });
    expect(second.status).toBe(200);
    expect(store.qna_posts[0]).toMatchObject({
      title: "가림2",
      body: "가림2 본문",
      original_title: "원래 제목",
      original_body: "원래 본문",
    });
  });

  test("오래된 updatedAt 은 409 이고 아무것도 바꾸지 않는다", async () => {
    const target = postRow({ title: "원래 제목", body: "원래 본문" });
    store.qna_posts = [target];
    setup();
    const r = await post(
      "redact",
      { id: target.id, updated_at: "old" },
      { title: "가림", body: "가림" },
    );
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("qna_post_stale");
    expect(store.qna_posts[0]).toMatchObject({
      title: "원래 제목",
      original_title: null,
    });
  });

  test("없는 글은 404", async () => {
    setup();
    const r = await post(
      "redact",
      { id: "40000000-0000-4000-8000-000000000000", updated_at: "x" },
      { title: "가림", body: "가림" },
    );
    expect(r.status).toBe(404);
  });
});

describe("쓰기 DB 오류", () => {
  test("check 위반(23514)은 400 VALIDATION_FAILED 이고 오류 문구를 싣지 않는다", async () => {
    const target = postRow();
    store.qna_posts = [target];
    setup();
    store.updateError = { code: "23514", message: "check 위반 비밀 본문" };
    const r = await post("hide", target);
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(JSON.stringify(r.body)).not.toContain("비밀 본문");
  });

  test("그 밖의 DB 오류는 500 이고 글 내용이 console.error 에 닿지 않는다", async () => {
    const target = postRow();
    store.qna_posts = [target];
    setup();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    store.updateError = {
      code: "XX000",
      message: "Failing row contains (비밀 본문, 010-1234-5678)",
    };
    const r = await post("redact", target, { title: "가림", body: "가림" });
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toMatch(/비밀|010/);
    expect(logged).toHaveBeenCalled();
    // 오류 객체는 JSON 으로 {} 가 되므로 message 와 stack 까지 글로 펴서 본다.
    const text = logged.mock.calls
      .flat()
      .map((arg) =>
        arg instanceof Error ? `${arg.message}\n${arg.stack}` : String(arg),
      )
      .join("\n");
    expect(text).not.toMatch(/비밀|010/);
    expect(text).toContain("qna db XX000");
  });
});
