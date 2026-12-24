import { QNA_PAGE_SIZE } from "@winning/shared/qna/posts.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callQna,
  createQnaFake,
  type QnaFakeOptions,
  USER_ID,
} from "#api/_lib/qna/route.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

vi.mock("#api/_lib/consult/notify.js", () => ({
  notifyConsultReceived: vi.fn(async () => undefined),
}));

vi.mock("#api/_lib/qna/attachments.js", () => ({
  attachUploads: vi.fn(async () => undefined),
}));

import { notifyConsultReceived } from "#api/_lib/consult/notify.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { attachUploads } from "#api/_lib/qna/attachments.js";
import { qna } from "#api/_routes/qna/app.js";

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

beforeEach(() => {
  setup();
  vi.mocked(notifyConsultReceived).mockReset();
  vi.mocked(notifyConsultReceived).mockResolvedValue(undefined);
  vi.mocked(attachUploads).mockReset();
  vi.mocked(attachUploads).mockResolvedValue(undefined);
});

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
  test("끝을 넘은 쪽(PostgREST 범위 오류 PGRST103)은 빈 목록이고 건수는 실제 값이다", async () => {
    setup({
      tables: {
        qna_posts: (q) =>
          q.calls.some((c) => c.method === "range" && c.args[0] !== 0)
            ? {
                data: null,
                error: {
                  code: "PGRST103",
                  message: "Requested range not satisfiable",
                },
              }
            : { data: [row()], count: 3 },
      },
    });

    const res = await callQna(app, "GET", "/api/qna/posts?page=9999");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      items: [],
      total: 3,
      page: 9999,
      pageSize: QNA_PAGE_SIZE,
    });
  });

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
      title: "제목",
      locked: true,
      unpublished: false,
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
    // 같은 시각 글이 있어도 쪽 사이에서 겹치거나 빠지지 않는다.
    expect(calls).toContainEqual({
      method: "order",
      args: ["id", { ascending: false }],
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

  test("로그인 없는 목록은 미게시 글을 서버에서 뺀다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts");
    expect(postsQuery(fake)).toContainEqual({
      method: "is",
      args: ["hidden_at", null],
    });
    expect(postsQuery(fake).some((c) => c.method === "or")).toBe(false);
  });

  test("로그인한 목록은 미게시 글 중 본인 글만 남긴다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts", { token: true });
    const calls = postsQuery(fake);
    expect(calls).toContainEqual({
      method: "or",
      args: [`hidden_at.is.null,author_id.eq.${USER_ID}`],
    });
    expect(calls).not.toContainEqual({
      method: "is",
      args: ["hidden_at", null],
    });
  });

  test("본인 미게시 글은 unpublished 로 내려간다", async () => {
    setup({
      tables: {
        qna_posts: () => ({
          data: [
            row({ author_id: USER_ID, hidden_at: "2026-12-04T00:00:00Z" }),
          ],
          count: 1,
        }),
      },
    });
    const res = await callQna(app, "GET", "/api/qna/posts", { token: true });
    expect(((res.body?.items ?? []) as unknown[])[0]).toMatchObject({
      unpublished: true,
      locked: false,
      isMine: true,
    });
  });

  test("제목 검색은 비밀글도 포함하고 검색어는 or() 에 넣지 않는다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts?q=%EB%B9%84%EB%B0%80_%25,x)", {
      token: true,
    });
    const calls = postsQuery(fake);
    expect(calls).toContainEqual({
      method: "ilike",
      args: ["title", "%비밀\\_\\%x%"],
    });
    const or = calls.find((c) => c.method === "or")?.args[0] as string;
    expect(or).toBe(`hidden_at.is.null,author_id.eq.${USER_ID}`);
    expect(or).not.toContain("is_secret");
    expect(or).not.toContain("비밀");
  });

  test("로그인 없는 검색도 비밀글은 거르지 않고 미게시 글만 뺀다", async () => {
    const fake = setup();
    await callQna(app, "GET", "/api/qna/posts?q=abc");
    const calls = postsQuery(fake);
    expect(calls).toContainEqual({ method: "is", args: ["hidden_at", null] });
    expect(calls.some((c) => c.method === "or")).toBe(false);
    expect(calls.some((c) => c.args[0] === "is_secret")).toBe(false);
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

const NEW_ID = "33333333-3333-4333-8333-333333333333";
const AID = "44444444-4444-4444-8444-444444444444";

const CREATED = {
  id: NEW_ID,
  created_at: "2026-12-04T05:06:07.123+00:00",
};

const USAGE_BODY = {
  kind: "usage",
  title: " 제목 ",
  body: "본문",
  isSecret: false,
  intro: null,
  attachmentIds: [],
};

const INTRO_BODY = {
  ...USAGE_BODY,
  kind: "intro",
  intro: {
    orgName: "A학교",
    orgType: "school",
    contactName: "박담당",
    expectedUsers: 30,
  },
};

interface MemberFake {
  switch?: unknown;
  profile?: Record<string, unknown> | null;
  tenant?: Record<string, unknown> | null;
  rpcError?: { code: string; details?: string } | null;
}

function memberFake(options: MemberFake = {}) {
  const fake = setup({
    tables: {
      app_settings: () => ({
        data: "switch" in options ? { value: options.switch } : { value: true },
        error: null,
      }),
      profiles: () => ({
        data:
          options.profile === undefined
            ? { name: "김하늘", tenant_id: "t1", school_name: "옛학교" }
            : options.profile,
        error: null,
      }),
      tenants: () => ({
        data:
          options.tenant === undefined
            ? { name: "위닝고등학교", is_catch_all: false }
            : options.tenant,
        error: null,
      }),
    },
    rpcs: {
      fn_qna_create_post: () =>
        options.rpcError
          ? { data: null, error: options.rpcError }
          : { data: CREATED, error: null },
    },
  });
  return fake;
}

describe("GET /api/qna/posts/author", () => {
  test("로그인이 없으면 401", async () => {
    memberFake();
    const res = await callQna(app, "GET", "/api/qna/posts/author");
    expect(res.status).toBe(401);
  });

  test("저장할 때와 같은 규칙으로 이름과 소속을 준다", async () => {
    memberFake();
    const res = await callQna(app, "GET", "/api/qna/posts/author", {
      token: true,
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: "김하늘", org: "위닝고등학교" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("기관이 기본 소속이면 학교 이름을 준다", async () => {
    memberFake({ tenant: { name: "기본", is_catch_all: true } });
    const res = await callQna(app, "GET", "/api/qna/posts/author", {
      token: true,
    });
    expect(res.body).toEqual({ name: "김하늘", org: "옛학교" });
  });

  test("이름이 없으면 저장과 같이 400", async () => {
    memberFake({
      profile: { name: null, tenant_id: null, school_name: null },
    });
    const res = await callQna(app, "GET", "/api/qna/posts/author", {
      token: true,
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "qna_profile_name_missing" });
  });
});

describe("POST /api/qna/posts", () => {
  test("로그인이 없으면 401", async () => {
    memberFake();
    const res = await callQna(app, "POST", "/api/qna/posts", {
      body: USAGE_BODY,
    });
    expect(res.status).toBe(401);
  });

  test("본문 형식이 틀리면 400", async () => {
    memberFake();
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: { ...USAGE_BODY, title: "" },
    });
    expect(res.status).toBe(400);
  });

  test.each([
    ["행 없음", "none"],
    ["false", false],
    ["문자열 true", "true"],
  ])(
    "스위치가 닫혀 있으면(%s) 403 BOARD_CLOSED 이고 저장하지 않는다",
    async (_name, value) => {
      const fake =
        value === "none"
          ? setup({
              tables: { app_settings: () => ({ data: null, error: null }) },
            })
          : memberFake({ switch: value });
      const res = await callQna(app, "POST", "/api/qna/posts", {
        token: true,
        body: USAGE_BODY,
      });
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: "qna_board_closed" });
      expect(fake.recorder.rpcCalls).toHaveLength(0);
      expect(attachUploads).not.toHaveBeenCalled();
    },
  );

  test("프로필 이름이 비어 있으면 400 PROFILE_NAME_MISSING 이고 대신 채우지 않는다", async () => {
    const fake = memberFake({
      profile: { name: "  ", tenant_id: null, school_name: null },
    });
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: USAGE_BODY,
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "qna_profile_name_missing" });
    expect(fake.recorder.rpcCalls).toHaveLength(0);
  });

  test("이름과 소속(기관 이름)을 서버가 채워 fn_qna_create_post 를 부르고 201 { id }", async () => {
    const fake = memberFake();
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: { ...USAGE_BODY, attachmentIds: [AID] },
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: NEW_ID });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(attachUploads).toHaveBeenCalledWith(fake.client, USER_ID, [AID]);
    expect(fake.recorder.rpcCalls).toEqual([
      {
        name: "fn_qna_create_post",
        args: {
          p_author_id: USER_ID,
          p_author_name: "김하늘",
          p_author_org: "위닝고등학교",
          p_kind: "usage",
          p_title: "제목",
          p_body: "본문",
          p_is_secret: false,
          p_org_name: null,
          p_org_type: null,
          p_contact_name: null,
          p_expected_users: null,
          p_attachment_ids: [AID],
        },
      },
    ]);
    expect(notifyConsultReceived).not.toHaveBeenCalled();
  });

  test.each([
    [
      "기관이 기본 소속이면 학교 이름",
      { name: "기본", is_catch_all: true },
      "옛학교",
    ],
    ["기관이 없으면 학교 이름", null, "옛학교"],
  ])("소속: %s", async (_name, tenant, expected) => {
    const fake = memberFake({ tenant });
    await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: USAGE_BODY,
    });
    expect(fake.recorder.rpcCalls[0]?.args.p_author_org).toBe(expected);
  });

  test("기관도 학교 이름도 없으면 소속은 null", async () => {
    const fake = memberFake({
      profile: { name: "김하늘", tenant_id: null, school_name: null },
    });
    await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: USAGE_BODY,
    });
    expect(fake.recorder.rpcCalls[0]?.args.p_author_org).toBeNull();
  });

  test("첨부 검사가 거절하면 그 오류가 나가고 글은 저장하지 않는다", async () => {
    const fake = memberFake();
    vi.mocked(attachUploads).mockRejectedValue(
      new ProblemError(400, "x", "qna_file_content"),
    );
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: { ...USAGE_BODY, attachmentIds: [AID] },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "qna_file_content" });
    expect(fake.recorder.rpcCalls).toHaveLength(0);
  });

  test.each([
    ["WC111", 429, "qna_post_rate_limited"],
    ["WC112", 400, "qna_attachment_invalid"],
    ["WC113", 400, "qna_attachment_limit"],
    ["23514", 400, "VALIDATION_FAILED"],
  ])("DB 오류 %s 는 %i %s", async (code, status, problem) => {
    memberFake({ rpcError: { code } });
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: USAGE_BODY,
    });
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ code: problem });
  });

  test("그 밖의 DB 오류는 500 이고 로그에는 코드만 남는다", async () => {
    memberFake({ rpcError: { code: "XX000", details: "비밀 본문 문장" } });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: USAGE_BODY,
    });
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

  test("도입 문의는 저장 뒤 담당자 알림을 신청자명과 접수 시각으로 보낸다", async () => {
    const fake = memberFake();
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: INTRO_BODY,
    });
    expect(res.status).toBe(201);
    expect(fake.recorder.rpcCalls[0]?.args).toMatchObject({
      p_kind: "intro",
      p_org_name: "A학교",
      p_org_type: "school",
      p_contact_name: "박담당",
      p_expected_users: 30,
    });
    expect(notifyConsultReceived).toHaveBeenCalledWith(fake.client, {
      route: "qnaIntro",
      table: "qna_posts",
      rowId: NEW_ID,
      applicantName: "박담당",
      receivedAt: "2026-12-04T05:06:07.123Z",
      authorId: USER_ID,
    });
  });

  test("알림이 던져도 글 등록 응답은 성공이다", async () => {
    memberFake();
    vi.mocked(notifyConsultReceived).mockRejectedValue(new Error("alert down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await callQna(app, "POST", "/api/qna/posts", {
      token: true,
      body: INTRO_BODY,
    });
    expect(res.status).toBe(201);
    spy.mockRestore();
  });
});

const EDIT_BODY = {
  title: " 새 제목 ",
  body: "새 본문",
  isSecret: true,
  intro: null,
  attachmentIds: [AID],
};

function editState(over: Record<string, unknown> = {}) {
  return {
    id: ID,
    kind: "usage",
    author_id: USER_ID,
    deleted_at: null,
    answered_at: null,
    status: "waiting",
    redacted_at: null,
    ...over,
  };
}

function editFake(
  options: {
    switch?: unknown;
    states?: (Record<string, unknown> | null)[];
    attached?: string[];
    rpcError?: { code: string; details?: string } | null;
    updated?: unknown[];
  } = {},
) {
  const states = [...(options.states ?? [editState()])];
  return setup({
    tables: {
      app_settings: () => ({
        data: { value: "switch" in options ? options.switch : true },
        error: null,
      }),
      qna_posts: (query) =>
        query.calls.some((call) => call.method === "update")
          ? { data: options.updated ?? [{ id: ID }], error: null }
          : {
              data: states.length > 1 ? states.shift() : states[0],
              error: null,
            },
      qna_attachments: () => ({
        data: (options.attached ?? []).map((id) => ({ id })),
        error: null,
      }),
    },
    rpcs: {
      fn_qna_update_post: () =>
        options.rpcError
          ? { data: null, error: options.rpcError }
          : { data: { id: ID }, error: null },
    },
  });
}

const patch = (body: unknown = EDIT_BODY, token = true) =>
  callQna(app, "PATCH", `/api/qna/posts/${ID}`, { token, body });

describe("PATCH /api/qna/posts/:id", () => {
  test("로그인이 없으면 401", async () => {
    editFake();
    expect((await patch(EDIT_BODY, false)).status).toBe(401);
  });

  test("스위치가 닫혀 있으면 403 이고 저장하지 않는다", async () => {
    const fake = editFake({ switch: false });
    const res = await patch();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "qna_board_closed" });
    expect(fake.recorder.rpcCalls).toHaveLength(0);
  });

  test("새 첨부만 검사하고 남길 첨부 전체 목록으로 fn_qna_update_post 를 부른다", async () => {
    const OLD = "55555555-5555-4555-8555-555555555555";
    const fake = editFake({ attached: [OLD] });
    const res = await patch({ ...EDIT_BODY, attachmentIds: [OLD, AID] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: ID });
    expect(attachUploads).toHaveBeenCalledWith(fake.client, USER_ID, [AID]);
    expect(fake.recorder.rpcCalls).toEqual([
      {
        name: "fn_qna_update_post",
        args: {
          p_post_id: ID,
          p_author_id: USER_ID,
          p_title: "새 제목",
          p_body: "새 본문",
          p_is_secret: true,
          p_org_name: null,
          p_org_type: null,
          p_contact_name: null,
          p_expected_users: null,
          p_attachment_ids: [OLD, AID],
        },
      },
    ]);
  });

  test("도입 글이 아닌데 intro 가 있으면 400", async () => {
    const fake = editFake();
    const res = await patch({
      ...INTRO_BODY,
      kind: undefined,
      attachmentIds: [],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(fake.recorder.rpcCalls).toHaveLength(0);
  });

  test("도입 글인데 intro 가 null 이면 400, 있으면 기관 정보를 넘긴다", async () => {
    const fake = editFake({
      states: [editState({ kind: "intro", status: "received" })],
    });
    expect((await patch({ ...EDIT_BODY, attachmentIds: [] })).status).toBe(400);
    const ok = await patch({
      ...INTRO_BODY,
      kind: undefined,
      attachmentIds: [],
    });
    expect(ok.status).toBe(200);
    expect(fake.recorder.rpcCalls[0]?.args).toMatchObject({
      p_org_name: "A학교",
      p_org_type: "school",
      p_contact_name: "박담당",
      p_expected_users: 30,
    });
  });

  test.each([
    ["없는 글", null, 404, "NOT_FOUND"],
    ["남의 글", editState({ author_id: "other" }), 404, "NOT_FOUND"],
    [
      "삭제된 글",
      editState({ deleted_at: "2026-12-04T00:00:00Z" }),
      404,
      "NOT_FOUND",
    ],
    [
      "답변된 글",
      editState({ answered_at: "2026-12-04T00:00:00Z", status: "answered" }),
      409,
      "qna_post_locked",
    ],
    [
      "상태가 상담 중인 도입 글",
      editState({ kind: "intro", status: "consulting" }),
      409,
      "qna_post_locked",
    ],
    [
      "가려진 글",
      editState({ redacted_at: "2026-12-04T00:00:00Z" }),
      409,
      "qna_post_redacted",
    ],
  ])("%s 은 %i %s 이고 저장하지 않는다", async (_name, state, status, code) => {
    const fake = editFake({ states: [state] });
    const res = await patch();
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ code });
    expect(fake.recorder.rpcCalls).toHaveLength(0);
  });

  test("판정 순서: 삭제 글이 답변됐고 가려졌어도 404, 답변된 글이 가려졌어도 locked", async () => {
    editFake({
      states: [
        editState({
          deleted_at: "2026-12-04T00:00:00Z",
          answered_at: "2026-12-04T00:00:00Z",
          redacted_at: "2026-12-04T00:00:00Z",
          status: "answered",
        }),
      ],
    });
    expect((await patch()).status).toBe(404);
    editFake({
      states: [
        editState({
          answered_at: "2026-12-04T00:00:00Z",
          redacted_at: "2026-12-04T00:00:00Z",
          status: "answered",
        }),
      ],
    });
    const res = await patch();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "qna_post_locked" });
  });

  test("고친 문구: 답변 글 409 는 안내 문구를 싣는다", async () => {
    editFake({
      states: [
        editState({ answered_at: "2026-12-04T00:00:00Z", status: "answered" }),
      ],
    });
    const res = await patch();
    expect(res.body).toMatchObject({
      detail: "답변이 등록된 글은 수정하거나 삭제할 수 없어요",
    });
  });

  test("읽은 뒤 답변이 달려 WC114 가 나면 다시 읽어 409 POST_LOCKED 로 답한다", async () => {
    editFake({
      states: [
        editState(),
        editState({ answered_at: "2026-12-04T00:00:00Z", status: "answered" }),
      ],
      rpcError: { code: "WC114" },
    });
    const res = await patch();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "qna_post_locked" });
  });

  test.each([
    ["WC111", 429, "qna_post_rate_limited"],
    ["WC112", 400, "qna_attachment_invalid"],
    ["WC113", 400, "qna_attachment_limit"],
  ])("DB 오류 %s 는 %i %s", async (code, status, problem) => {
    editFake({ rpcError: { code } });
    const res = await patch();
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ code: problem });
  });
});

describe("DELETE /api/qna/posts/:id", () => {
  const del = (token = true) =>
    callQna(app, "DELETE", `/api/qna/posts/${ID}`, { token });

  test("로그인이 없으면 401", async () => {
    editFake();
    expect((await del(false)).status).toBe(401);
  });

  test("스위치가 닫혀 있어도 삭제된다: 조건을 건 갱신으로 deleted_at 을 찍고 204", async () => {
    const fake = editFake({ switch: false });
    const res = await del();
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
    expect(fake.recorder.queries.some((q) => q.table === "app_settings")).toBe(
      false,
    );
    const calls = postsQuery(fake);
    expect(calls[0]?.method).toBe("update");
    expect(calls[0]?.args[0]).toMatchObject({ deleted_at: expect.any(String) });
    expect(calls).toContainEqual({ method: "eq", args: ["id", ID] });
    expect(calls).toContainEqual({
      method: "eq",
      args: ["author_id", USER_ID],
    });
    expect(calls).toContainEqual({ method: "is", args: ["answered_at", null] });
    expect(calls).toContainEqual({ method: "is", args: ["deleted_at", null] });
    expect(calls).toContainEqual({
      method: "in",
      args: ["status", ["waiting", "received"]],
    });
  });

  test.each([
    ["없는 글", null, 404, "NOT_FOUND"],
    ["남의 글", editState({ author_id: "other" }), 404, "NOT_FOUND"],
    [
      "이미 삭제된 글",
      editState({ deleted_at: "2026-12-04T00:00:00Z" }),
      404,
      "NOT_FOUND",
    ],
    [
      "답변된 글",
      editState({ answered_at: "2026-12-04T00:00:00Z", status: "answered" }),
      409,
      "qna_post_locked",
    ],
  ])(
    "갱신된 행이 없으면 다시 읽어 %s 는 %i %s",
    async (_name, state, status, code) => {
      editFake({ states: [state], updated: [] });
      const res = await del();
      expect(res.status).toBe(status);
      expect(res.body).toMatchObject({ code });
    },
  );
});
