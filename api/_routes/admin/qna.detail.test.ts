// GET /api/admin/qna/posts/:id 와 :id/attachments/:attId 계약 검증. 상세는 전체 이름, 비밀글 원문, 가리기 전 원문, 뺀 첨부까지 주고 서명 URL 은 주지 않는다.
// 첨부는 누를 때마다 서명 URL 하나이고, 그 글의 첨부가 아니면 404 다.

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

import { adminDetailSchema } from "@winning/shared/qna/admin.js";
import {
  QNA_BUCKET,
  QNA_SIGNED_URL_SECONDS,
} from "@winning/shared/qna/uploads.js";
import { app } from "#api/_routes/app.js";

const detail = { app, path: "/api/admin/qna/posts/:id" };
const attachment = {
  app,
  path: "/api/admin/qna/posts/:id/attachments/:attId",
};

const ANSWERER = "20000000-0000-4000-8000-000000000002";
const ATT_A = "30000000-0000-4000-8000-00000000000a";
const ATT_B = "30000000-0000-4000-8000-00000000000b";
const MISSING = "40000000-0000-4000-8000-000000000000";

let store: QnaStore;
const signed = vi.fn();

function setup(level: string | null = "view") {
  const fake = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  kit.admin = {
    ...fake,
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: (...args: unknown[]) => signed(bucket, ...args),
      }),
    },
  };
  return fake;
}

beforeEach(() => {
  store = createQnaStore({
    profiles: [{ id: ANSWERER, name: "프로필 이름" }],
    admin_member_directory: [
      { profile_id: ANSWERER, member_name: "김본사", status: "active" },
    ],
  });
  signed.mockReset();
  signed.mockResolvedValue({
    data: { signedUrl: "https://signed.example/x" },
    error: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/qna/posts/:id", () => {
  test("비밀글 원문과 가리기 전 원문, 뺀 첨부 표시, 답변자 이름, 원래 updated_at 을 준다", async () => {
    const post = postRow({
      is_secret: true,
      body: "비밀 본문",
      title: "가려진 제목",
      redacted_at: "2026-11-30T00:00:00+00:00",
      original_title: "원래 제목",
      original_body: "원래 본문",
      answer_body: "답변입니다",
      answered_at: "2026-11-30T05:00:00+00:00",
      answered_by: ANSWERER,
      status: "answered",
      admin_memo: "메모",
      hidden_at: "2026-11-30T06:00:00+00:00",
    });
    store.qna_posts = [post, postRow()];
    store.qna_attachments = [
      {
        id: ATT_A,
        post_id: post.id,
        original_name: "a.png",
        mime: "image/png",
        byte_size: 10,
        detached_at: null,
        created_at: "2026-11-30T00:00:00+00:00",
      },
      {
        id: ATT_B,
        post_id: post.id,
        original_name: "b.pdf",
        mime: "application/pdf",
        byte_size: 20,
        detached_at: "2026-11-30T01:00:00+00:00",
        created_at: "2026-11-30T00:00:01+00:00",
      },
      {
        id: "x",
        post_id: "other",
        original_name: "c.png",
        mime: "image/png",
        byte_size: 1,
        detached_at: null,
        created_at: "2026-11-30T00:00:00+00:00",
      },
    ];
    setup();
    const r = await callRoute(detail, { query: { id: String(post.id) } });
    expect(r.status).toBe(200);
    const body = adminDetailSchema.parse(r.body);
    expect(body).toMatchObject({
      id: post.id,
      isSecret: true,
      body: "비밀 본문",
      authorName: "홍길동",
      answer: {
        body: "답변입니다",
        answeredAt: "2026-11-30T05:00:00.000Z",
        answeredByName: "김본사",
      },
      adminMemo: "메모",
      hiddenAt: "2026-11-30T06:00:00.000Z",
      redactedAt: "2026-11-30T00:00:00.000Z",
      original: { title: "원래 제목", body: "원래 본문" },
      updatedAt: post.updated_at,
      intro: null,
    });
    expect(body.attachments.map((a) => [a.id, a.detached])).toEqual([
      [ATT_A, false],
      [ATT_B, true],
    ]);
    expect(JSON.stringify(r.body)).not.toMatch(/signed|https:/);
  });

  test("가리지 않은 글은 original 이 null 이고 도입 칸을 준다", async () => {
    const post = introRow();
    store.qna_posts = [post];
    setup();
    const r = await callRoute(detail, { query: { id: String(post.id) } });
    expect(r.body).toMatchObject({
      original: null,
      answer: null,
      intro: { orgName: "한빛학원", expectedUsers: 30 },
    });
  });

  test("없는 글은 404, uuid 가 아니면 400, 권한이 없으면 403", async () => {
    setup();
    expect((await callRoute(detail, { query: { id: MISSING } })).status).toBe(
      404,
    );
    expect((await callRoute(detail, { query: { id: "nope" } })).status).toBe(
      400,
    );
    setup(null);
    const r = await callRoute(detail, { query: { id: MISSING } });
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
  });
});

describe("GET /api/admin/qna/posts/:id/attachments/:attId", () => {
  function seed() {
    const post = postRow();
    const other = postRow();
    store.qna_posts = [post, other];
    store.qna_attachments = [
      {
        id: ATT_A,
        post_id: post.id,
        path: "p/a.png",
        original_name: "한글 파일.png",
        detached_at: "2026-11-30T01:00:00+00:00",
      },
      {
        id: ATT_B,
        post_id: null,
        path: "p/b.png",
        original_name: "pending.png",
        detached_at: null,
      },
    ];
    return { post, other };
  }

  test("그 글의 첨부(뺀 첨부 포함)는 짧은 서명 URL 하나를 내려받기 이름과 함께 준다", async () => {
    const { post } = seed();
    setup();
    const r = await callRoute(attachment, {
      query: { id: String(post.id), attId: ATT_A },
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ url: "https://signed.example/x" });
    expect(signed).toHaveBeenCalledExactlyOnceWith(
      QNA_BUCKET,
      "p/a.png",
      QNA_SIGNED_URL_SECONDS,
      { download: "한글 파일.png" },
    );
  });

  test("다른 글의 첨부와 아직 글에 안 붙은 첨부는 404 이고 서명하지 않는다", async () => {
    const { other } = seed();
    setup();
    const otherPost = await callRoute(attachment, {
      query: { id: String(other.id), attId: ATT_A },
    });
    expect(otherPost.status).toBe(404);
    const pending = await callRoute(attachment, {
      query: { id: String(other.id), attId: ATT_B },
    });
    expect(pending.status).toBe(404);
    expect(signed).not.toHaveBeenCalled();
  });

  test("서명 실패는 500 이고 원인 문구를 싣지 않는다", async () => {
    const { post } = seed();
    setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    signed.mockResolvedValue({
      data: null,
      error: { message: "비밀 한글 파일.png" },
    });
    const r = await callRoute(attachment, {
      query: { id: String(post.id), attId: ATT_A },
    });
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("비밀");
  });
});
