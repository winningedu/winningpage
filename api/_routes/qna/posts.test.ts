import { beforeEach, describe, expect, test, vi } from "vitest";
import { QNA_PAGE_SIZE, QNA_SECRET_TITLE } from "../../../shared/qna/posts.js";
import {
  callQna,
  createQnaFake,
  type QnaFakeOptions,
  USER_ID,
} from "../../_lib/qna/route.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "../../_lib/hono/root.js";
import { qna } from "./app.js";

const app = createRootApp().route("/api/qna", qna);

function row(over: Record<string, unknown> = {}) {
  return {
    id: "p1",
    number: 1,
    kind: "usage",
    title: "제목",
    body: "본문",
    is_secret: false,
    author_id: "someone-else",
    author_name: "김하늘",
    author_org: "위닝고",
    status: "waiting",
    created_at: "2026-12-04T01:02:03+00:00",
    answer_body: null,
    answered_at: null,
    hidden_at: null,
    redacted_at: null,
    org_name: null,
    org_type: null,
    contact_name: null,
    expected_users: null,
    ...over,
  };
}

function setup(options: QnaFakeOptions = {}) {
  const fake = createQnaFake(options);
  state.db = fake.client;
  return fake;
}

const postsQuery = (fake: ReturnType<typeof setup>) =>
  fake.recorder.queries.find((q) => q.table === "qna_posts")?.calls ?? [];

beforeEach(() => setup());

const ID = "22222222-2222-4222-8222-222222222222";

function detailFake(
  post: Record<string, unknown> | null,
  attachments: unknown[] = [],
) {
  return setup({
    tables: {
      qna_posts: () => ({ data: post, error: null }),
      qna_attachments: () => ({ data: attachments, error: null }),
    },
  });
}

describe("GET /api/qna/posts/:id", () => {
  test("없거나 삭제된 글은 404 이고 삭제 글은 조건으로 걸러 읽는다", async () => {
    const fake = detailFake(null);
    const res = await callQna(app, "GET", `/api/qna/posts/${ID}`);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "NOT_FOUND" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(postsQuery(fake)).toContainEqual({
      method: "is",
      args: ["deleted_at", null],
    });
    expect(postsQuery(fake)).toContainEqual({ method: "eq", args: ["id", ID] });
  });

  test.each([
    ["비밀글", { is_secret: true }],
    ["숨김 글", { hidden_at: "2026-12-04T00:00:00Z" }],
  ])("남의 %s 은 404 이고 첨부도 읽지 않는다", async (_name, over) => {
    const fake = detailFake(row(over));
    const res = await callQna(app, "GET", `/api/qna/posts/${ID}`, {
      token: true,
    });
    expect(res.status).toBe(404);
    expect(
      fake.recorder.queries.some((q) => q.table === "qna_attachments"),
    ).toBe(false);
  });

  test("본인의 잠긴 글은 열리고 own 에 소속과 가림 여부가 있다", async () => {
    detailFake(
      row({
        is_secret: true,
        author_id: USER_ID,
        redacted_at: "2026-12-04T00:00:00Z",
      }),
    );
    const res = await callQna(app, "GET", `/api/qna/posts/${ID}`, {
      token: true,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      isMine: true,
      authorName: "김하늘",
      own: { authorOrg: "위닝고", intro: null, redacted: true },
    });
    expect(JSON.stringify(res.body)).not.toContain("original_");
  });

  test("비회원 응답에는 attachments 키가 없고 첨부를 읽지 않으며 own 도 null", async () => {
    const fake = detailFake(row());
    const res = await callQna(app, "GET", `/api/qna/posts/${ID}`);
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("attachments");
    expect(res.body?.own).toBeNull();
    expect(
      fake.recorder.queries.some((q) => q.table === "qna_attachments"),
    ).toBe(false);
  });

  test("회원은 빼지 않은 첨부 목록을 받고 답변은 Z 시각이다", async () => {
    const fake = detailFake(
      row({
        answer_body: "답",
        answered_at: "2026-12-05T00:00:00+00:00",
        status: "answered",
      }),
      [
        {
          id: "a1",
          original_name: "a.pdf",
          mime: "application/pdf",
          byte_size: 5,
        },
      ],
    );
    const res = await callQna(app, "GET", `/api/qna/posts/${ID}`, {
      token: true,
    });
    expect(res.body).toMatchObject({
      attachments: [
        {
          id: "a1",
          originalName: "a.pdf",
          mime: "application/pdf",
          byteSize: 5,
        },
      ],
      answer: { body: "답", answeredAt: "2026-12-05T00:00:00.000Z" },
    });
    const calls =
      fake.recorder.queries.find((q) => q.table === "qna_attachments")?.calls ??
      [];
    expect(calls).toContainEqual({ method: "eq", args: ["post_id", "p1"] });
    expect(calls).toContainEqual({ method: "is", args: ["detached_at", null] });
  });

  test("id 가 uuid 가 아니면 400", async () => {
    expect((await callQna(app, "GET", "/api/qna/posts/abc")).status).toBe(400);
  });
});

describe("GET /api/qna/posts", () => {
  test("삭제 글을 빼고 최신순으로 한 쪽씩 읽고 Z 시각과 가린 이름만 준다", async () => {
    const fake = setup({
      tables: {
        qna_posts: () => ({
          data: [
            row({ is_secret: true, author_id: "o1" }),
            row({ id: "p2", author_name: "박" }),
          ],
          count: 23,
        }),
      },
    });

    const res = await callQna(app, "GET", "/api/qna/posts?page=2");

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.body).toMatchObject({
      total: 23,
      page: 2,
      pageSize: QNA_PAGE_SIZE,
    });
    const items = res.body?.items as Record<string, unknown>[];
    expect(items[0]).toMatchObject({
      title: QNA_SECRET_TITLE,
      locked: true,
      authorName: "김*늘",
      createdAt: "2026-12-04T01:02:03.000Z",
      isMine: false,
    });
    expect(items[1]).toMatchObject({ authorName: "*" });
    const text = JSON.stringify(res.body);
    for (const leaked of [
      "author_id",
      "authorId",
      "someone-else",
      "위닝고",
      "admin_memo",
    ]) {
      expect(text).not.toContain(leaked);
    }
    const calls = postsQuery(fake);
    expect(calls).toContainEqual({ method: "is", args: ["deleted_at", null] });
    expect(calls).toContainEqual({
      method: "order",
      args: ["created_at", { ascending: false }],
    });
    expect(calls).toContainEqual({
      method: "range",
      args: [QNA_PAGE_SIZE, QNA_PAGE_SIZE * 2 - 1],
    });
    expect(calls.find((c) => c.method === "select")?.args[1]).toEqual({
      count: "exact",
    });
  });

  test("본인 글의 이름과 제목은 그대로, 본인의 잠긴 글도 제목이 보인다", async () => {
    setup({
      tables: {
        qna_posts: () => ({
          data: [row({ is_secret: true, author_id: USER_ID })],
          count: 1,
        }),
      },
    });
    const res = await callQna(app, "GET", "/api/qna/posts", { token: true });
    expect(((res.body?.items ?? []) as unknown[])[0]).toMatchObject({
      title: "제목",
      locked: true,
      authorName: "김하늘",
      isMine: true,
    });
  });

  test("제목 검색은 잠기지 않은 글과 본인 글에만 걸고 검색어는 or() 에 넣지 않는다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts?q=%EB%B9%84%EB%B0%80_%25,x)", {
      token: true,
    });
    const calls = postsQuery(fake);
    expect(calls).toContainEqual({
      method: "or",
      args: [
        `and(is_secret.eq.false,hidden_at.is.null),author_id.eq.${USER_ID}`,
      ],
    });
    expect(calls).toContainEqual({
      method: "ilike",
      args: ["title", "%비밀\\_\\%x%"],
    });
    const or = calls.find((c) => c.method === "or")?.args[0] as string;
    expect(or).not.toContain("비밀");
  });

  test("로그인 없는 검색은 잠기지 않은 글만 건다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts?q=abc");
    expect(postsQuery(fake)).toContainEqual({
      method: "or",
      args: ["and(is_secret.eq.false,hidden_at.is.null)"],
    });
  });

  test("검색어가 없으면 잠금 조건을 걸지 않고 목록에 잠긴 글을 둔다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts");
    expect(postsQuery(fake).some((c) => c.method === "or")).toBe(false);
    expect(postsQuery(fake).some((c) => c.method === "ilike")).toBe(false);
  });

  test("kind 로 거른다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts?kind=intro");
    expect(postsQuery(fake)).toContainEqual({
      method: "eq",
      args: ["kind", "intro"],
    });
  });

  test("mine=true 에 토큰이 없으면 401 UNAUTHENTICATED 이고 DB 를 읽지 않는다", async () => {
    const fake = setup();
    const res = await callQna(app, "GET", "/api/qna/posts?mine=true");
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(fake.recorder.queries).toHaveLength(0);
  });

  test("mine=true 에 회원이면 author_id 로 건다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts?mine=true", { token: true });
    expect(postsQuery(fake)).toContainEqual({
      method: "eq",
      args: ["author_id", USER_ID],
    });
  });

  test("잘못된 쪽 번호는 400", async () => {
    const res = await callQna(app, "GET", "/api/qna/posts?page=0");
    expect(res.status).toBe(400);
  });

  test("DB 오류는 코드만 로그에 남고 응답은 500 이다", async () => {
    setup({
      tables: {
        qna_posts: () => ({
          data: null,
          error: { code: "XX000", details: "비밀 본문 문장" },
        }),
      },
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await callQna(app, "GET", "/api/qna/posts");
    expect(res.status).toBe(500);
    const logged = spy.mock.calls
      .flat()
      .map((arg) =>
        arg instanceof Error
          ? `${arg.message} ${JSON.stringify(arg)}`
          : String(arg),
      )
      .join(" ");
    expect(logged).toContain("qna db XX000");
    expect(logged).not.toContain("비밀 본문 문장");
    spy.mockRestore();
  });
});
