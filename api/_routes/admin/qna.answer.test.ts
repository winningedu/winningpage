// POST /api/admin/qna/posts/:id/answer 계약 검증. 첫 답변만 받고(수정 없음), 화면이 받은 updatedAt 과 같을 때만 쓴다.
// 행이 돌아온 요청만 알림톡을 보내므로 두 관리자가 동시에 눌러도 한 번이다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "../../_lib/adminRoute.testkit.js";
import {
  createQnaStore,
  introRow,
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

const notify = vi.hoisted(() => ({ answered: vi.fn() }));

vi.mock("../../_lib/qna/notify.js", () => ({
  notifyQnaAnswered: notify.answered,
}));

import { adminAnswerSavedSchema } from "../../../shared/qna/admin.js";
import { app } from "../app.js";

const route = { app, path: "/api/admin/qna/posts/:id/answer" };
const AUTHOR = "10000000-0000-4000-8000-000000000001";

let store: QnaStore;

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const answer = (
  post: { id: unknown; updated_at: unknown },
  body: Record<string, unknown> = {},
) =>
  callRoute(route, {
    method: "POST",
    query: { id: String(post.id) },
    body: { updatedAt: post.updated_at, body: "답변드립니다", ...body },
  });

beforeEach(() => {
  store = createQnaStore();
  notify.answered.mockReset();
  notify.answered.mockResolvedValue("sent");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/admin/qna/posts/:id/answer", () => {
  test("view 권한이면 403 이고 쓰지 않는다", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup("view");
    const r = await answer(post);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(store.qna_posts[0]?.answer_body).toBeNull();
  });

  test("이용 문의 첫 답변은 답변과 상태 answered 를 쓰고 알림을 한 번 보내 그 결과를 돌려준다", async () => {
    const post = postRow({ title: "문의 제목" });
    store.qna_posts = [post];
    const admin = setup();
    const loadedAt = String(post.updated_at);
    notify.answered.mockResolvedValue("no_phone");

    const r = await answer(post);

    expect(r.status).toBe(200);
    const saved = adminAnswerSavedSchema.parse(r.body);
    expect(saved.notice).toBe("no_phone");
    expect(saved.updatedAt).toBe(store.qna_posts[0]?.updated_at);
    expect(saved.updatedAt).not.toBe(loadedAt);
    expect(store.qna_posts[0]).toMatchObject({
      answer_body: "답변드립니다",
      status: "answered",
      answered_by: "admin-1",
    });
    expect(typeof store.qna_posts[0]?.answered_at).toBe("string");
    expect(notify.answered).toHaveBeenCalledTimes(1);
    expect(notify.answered).toHaveBeenCalledWith(admin, {
      postId: post.id,
      authorId: AUTHOR,
      title: "문의 제목",
      answeredAt: new Date(
        String(store.qna_posts[0]?.answered_at),
      ).toISOString(),
    });
  });

  test("도입 문의는 상태를 바꾸지 않는다", async () => {
    const post = introRow({ status: "consulting" });
    store.qna_posts = [post];
    setup();
    const r = await answer(post);
    expect(r.status).toBe(200);
    expect(store.qna_posts[0]).toMatchObject({
      answer_body: "답변드립니다",
      status: "consulting",
    });
  });

  test("이미 답변된 글에 다시 답하면 409 STALE 이고 알림도 없다", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    const first = await answer(post);
    const fresh = {
      id: post.id,
      updated_at: (first.body as { updatedAt: string }).updatedAt,
    };
    notify.answered.mockClear();

    const second = await answer(fresh, { body: "덮어쓰기" });

    expect(second.status).toBe(409);
    expect(problemCode(second.body)).toBe("qna_post_stale");
    expect(store.qna_posts[0]?.answer_body).toBe("답변드립니다");
    expect(notify.answered).not.toHaveBeenCalled();
  });

  test("오래된 updatedAt 은 409 STALE 이고 쓰지 않는다", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    const r = await answer(post, {
      updatedAt: "2026-01-01T00:00:00.000000+00:00",
    });
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("qna_post_stale");
    expect(store.qna_posts[0]?.answer_body).toBeNull();
    expect(notify.answered).not.toHaveBeenCalled();
  });

  test("삭제된 글에는 답할 수 없다(409)", async () => {
    const post = postRow({ deleted_at: "2026-11-30T00:00:00+00:00" });
    store.qna_posts = [post];
    setup();
    expect((await answer(post)).status).toBe(409);
  });

  test("없는 글은 404", async () => {
    setup();
    const r = await answer({
      id: "40000000-0000-4000-8000-000000000000",
      updated_at: "x",
    });
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
  });

  test("알림 함수가 던져도 답변은 저장됐으므로 notice failed 로 200", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    notify.answered.mockRejectedValue(new Error("boom"));
    const r = await answer(post);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ notice: "failed" });
    expect(store.qna_posts[0]?.answer_body).toBe("답변드립니다");
  });

  test("빈 답변은 400 VALIDATION_FAILED", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    const r = await answer(post, { body: "   " });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
  });
});
