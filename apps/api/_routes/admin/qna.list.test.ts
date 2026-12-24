// GET /api/admin/qna/posts 계약 검증. 최신순 목록, 숨긴 글과 삭제 글도 표시를 달아 준다. 본문, 답변, 원문은 주지 않는다(검토 14 N7).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "#api/_lib/adminRoute.testkit.js";
import {
  createQnaStore,
  introRow,
  postRow,
  type QnaStore,
  qnaTables,
} from "#api/_lib/qna/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { adminListSchema } from "@winning/shared/qna/admin.js";
import { QNA_PAGE_SIZE } from "@winning/shared/qna/posts.js";
import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/qna/posts" };

let store: QnaStore;

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const ASSIGNEE = "20000000-0000-4000-8000-000000000001";

beforeEach(() => {
  store = createQnaStore({
    profiles: [{ id: ASSIGNEE, name: "프로필 이름" }],
    admin_member_directory: [
      { profile_id: ASSIGNEE, member_name: "김본사", status: "active" },
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/qna/posts", () => {
  test("권한이 없으면 403 이고 글을 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await callRoute(route);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain("qna_posts");
  });

  test("최신순으로 숨긴 글과 삭제 글도 표시를 달아 준다", async () => {
    store.qna_posts = [
      postRow({ title: "오래된", created_at: "2026-11-01T00:00:00+00:00" }),
      postRow({
        title: "숨김",
        hidden_at: "2026-11-29T00:00:00+00:00",
        created_at: "2026-11-30T00:00:00+00:00",
      }),
      postRow({
        title: "삭제",
        deleted_at: "2026-11-29T00:00:00+00:00",
        is_secret: true,
        redacted_at: "2026-11-29T00:00:00+00:00",
        created_at: "2026-11-20T00:00:00+00:00",
      }),
    ];
    setup();
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    const body = adminListSchema.parse(r.body);
    expect(body.items.map((item) => item.title)).toEqual([
      "숨김",
      "삭제",
      "오래된",
    ]);
    expect(body.items[0]).toMatchObject({
      hidden: true,
      deleted: false,
      redacted: false,
      isSecret: false,
      authorName: "홍길동",
      createdAt: "2026-11-30T00:00:00.000Z",
    });
    expect(body.items[1]).toMatchObject({
      hidden: false,
      deleted: true,
      redacted: true,
      isSecret: true,
    });
    expect(body).toMatchObject({ total: 3, page: 1, pageSize: QNA_PAGE_SIZE });
  });

  test("목록은 본문, 답변, 원문, 메모를 읽지도 주지도 않는다", async () => {
    store.qna_posts = [
      postRow({
        body: "비밀 본문",
        answer_body: "비밀 답변",
        answered_at: "2026-11-30T00:00:00+00:00",
        original_title: "원래 제목",
        original_body: "원래 본문",
        admin_memo: "비밀 메모",
      }),
    ];
    const admin = setup();
    const r = await callRoute(route);
    expect(JSON.stringify(r.body)).not.toMatch(/비밀|원래/);
    const select = admin.queries
      .find((q) => q.table === "qna_posts")
      ?.calls.find((call) => call.method === "select")?.args[0] as string;
    expect(select).not.toMatch(/body|answer_body|original|admin_memo/);
    expect(
      (r.body as { items: { answered: boolean }[] }).items[0]?.answered,
    ).toBe(true);
  });

  test("도입 문의 칸과 담당자 이름을 한 번의 이름 조회로 붙인다", async () => {
    store.qna_posts = [
      introRow({ assignee_id: ASSIGNEE }),
      introRow({ assignee_id: ASSIGNEE }),
      postRow(),
    ];
    const admin = setup();
    const r = await callRoute(route);
    const body = adminListSchema.parse(r.body);
    expect(
      body.items.filter((item) => item.assigneeName === "김본사"),
    ).toHaveLength(2);
    expect(body.items.find((item) => item.kind === "intro")?.intro).toEqual({
      orgName: "한빛학원",
      orgType: "institution",
      contactName: "박담당",
      expectedUsers: 30,
    });
    expect(body.items.find((item) => item.kind === "usage")).toMatchObject({
      intro: null,
      assigneeName: null,
    });
    // 권한 확인이 profiles 를 한 번 읽는 것 말고는 이름을 admin_member_directory 에서 한 번에 읽는다.
    expect(admin.queries.filter((q) => q.table === "profiles")).toHaveLength(1);
    expect(
      admin.queries.filter((q) => q.table === "admin_member_directory"),
    ).toHaveLength(1);
  });

  test("유형과 상태 필터와 쪽을 적용한다", async () => {
    store.qna_posts = [
      ...Array.from({ length: QNA_PAGE_SIZE + 2 }, () =>
        postRow({
          kind: "usage",
          status: "answered",
          answered_at: "2026-11-30T00:00:00+00:00",
          answer_body: "답",
        }),
      ),
      postRow({ kind: "usage", status: "waiting" }),
      introRow(),
    ];
    setup();
    const second = await callRoute(route, {
      query: { kind: "usage", status: "answered", page: "2" },
    });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ total: QNA_PAGE_SIZE + 2, page: 2 });
    expect((second.body as { items: unknown[] }).items).toHaveLength(2);
  });

  test("알 수 없는 유형은 400 VALIDATION_FAILED", async () => {
    setup();
    const r = await callRoute(route, { query: { kind: "other" } });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
  });
});
