// PATCH /api/admin/qna/posts/:id/status, /memo, /assignee 계약 검증. 모두 화면이 받은 updatedAt 과 같을 때만 쓰고 새 updated_at 을 돌려준다.
// 상태와 담당자는 도입 문의만, 담당자는 활성 본사 관리자만 받는다.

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

import { adminSavedSchema } from "../../../shared/qna/admin.js";
import { app } from "../app.js";

const HQ = "20000000-0000-4000-8000-000000000001";
const SUSPENDED = "20000000-0000-4000-8000-000000000002";
const NOBODY = "20000000-0000-4000-8000-000000000003";

let store: QnaStore;

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

function patch(
  action: string,
  post: { id: unknown; updated_at: unknown },
  body: Record<string, unknown>,
) {
  return callRoute(
    { app, path: `/api/admin/qna/posts/:id/${action}` },
    {
      method: "PATCH",
      query: { id: String(post.id) },
      body: { updatedAt: post.updated_at, ...body },
    },
  );
}

beforeEach(() => {
  store = createQnaStore({
    admin_member_directory: [
      { profile_id: HQ, member_name: "김본사", status: "active" },
      { profile_id: SUSPENDED, member_name: "이정지", status: "suspended" },
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PATCH /api/admin/qna/posts/:id/status", () => {
  test("도입 문의 상태를 바꾸고 새 updatedAt 을 돌려준다", async () => {
    const post = introRow();
    store.qna_posts = [post];
    setup();
    const loadedAt = String(post.updated_at);
    const r = await patch("status", post, { status: "consulting" });
    expect(r.status).toBe(200);
    expect(adminSavedSchema.parse(r.body).updatedAt).toBe(
      store.qna_posts[0]?.updated_at,
    );
    expect(store.qna_posts[0]?.updated_at).not.toBe(loadedAt);
    expect(store.qna_posts[0]?.status).toBe("consulting");
  });

  test("이용 문의 상태는 답변을 따르므로 400 INTRO_ONLY", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    const r = await patch("status", post, { status: "done" });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("qna_intro_only");
    expect(store.qna_posts[0]?.status).toBe("waiting");
  });

  test("view 권한은 403, 오래된 updatedAt 은 409 STALE, 없는 글은 404", async () => {
    const post = introRow();
    store.qna_posts = [post];
    setup("view");
    expect((await patch("status", post, { status: "done" })).status).toBe(403);
    setup();
    const stale = await patch("status", post, {
      status: "done",
      updatedAt: "old",
    });
    expect(stale.status).toBe(409);
    expect(problemCode(stale.body)).toBe("qna_post_stale");
    expect(store.qna_posts[0]?.status).toBe("received");
    const missing = await patch(
      "status",
      { id: "40000000-0000-4000-8000-000000000000", updated_at: "x" },
      { status: "done" },
    );
    expect(missing.status).toBe(404);
  });

  test("도입 상태가 아닌 값은 400 VALIDATION_FAILED", async () => {
    const post = introRow();
    store.qna_posts = [post];
    setup();
    const r = await patch("status", post, { status: "answered" });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
  });
});

describe("PATCH /api/admin/qna/posts/:id/memo", () => {
  test("모든 유형에서 메모를 쓰고 지울 수 있다", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    const first = await patch("memo", post, { memo: "전화 예정" });
    expect(first.status).toBe(200);
    expect(store.qna_posts[0]?.admin_memo).toBe("전화 예정");
    const cleared = await patch(
      "memo",
      {
        id: post.id,
        updated_at: (first.body as { updatedAt: string }).updatedAt,
      },
      { memo: null },
    );
    expect(cleared.status).toBe(200);
    expect(store.qna_posts[0]?.admin_memo).toBeNull();
  });

  test("오래된 updatedAt 은 409 이고 메모를 쓰지 않는다", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    const r = await patch("memo", post, { memo: "x", updatedAt: "old" });
    expect(r.status).toBe(409);
    expect(store.qna_posts[0]?.admin_memo).toBeNull();
  });
});

describe("PATCH /api/admin/qna/posts/:id/assignee", () => {
  test("활성 본사 관리자를 담당자로 지정하고 null 로 비운다", async () => {
    const post = introRow();
    store.qna_posts = [post];
    setup();
    const set = await patch("assignee", post, { assigneeId: HQ });
    expect(set.status).toBe(200);
    expect(store.qna_posts[0]?.assignee_id).toBe(HQ);
    const cleared = await patch(
      "assignee",
      {
        id: post.id,
        updated_at: (set.body as { updatedAt: string }).updatedAt,
      },
      { assigneeId: null },
    );
    expect(cleared.status).toBe(200);
    expect(store.qna_posts[0]?.assignee_id).toBeNull();
  });

  test.each([
    ["정지된 관리자", SUSPENDED],
    ["관리자가 아닌 회원", NOBODY],
  ])(
    "%s 는 400 ASSIGNEE_INVALID 이고 쓰지 않는다",
    async (_label, assigneeId) => {
      const post = introRow();
      store.qna_posts = [post];
      setup();
      const r = await patch("assignee", post, { assigneeId });
      expect(r.status).toBe(400);
      expect(problemCode(r.body)).toBe("qna_assignee_invalid");
      expect(store.qna_posts[0]?.assignee_id).toBeNull();
    },
  );

  test("이용 문의는 400 INTRO_ONLY", async () => {
    const post = postRow();
    store.qna_posts = [post];
    setup();
    const r = await patch("assignee", post, { assigneeId: HQ });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("qna_intro_only");
  });
});
