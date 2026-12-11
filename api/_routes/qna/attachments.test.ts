import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callQna,
  createQnaFake,
  USER_ID,
} from "#api/_lib/qna/route.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { qna } from "#api/_routes/qna/app.js";

const app = createRootApp().route("/api/qna", qna);

const ID = "77777777-7777-4777-8777-777777777777";

const POST = {
  id: "p1",
  number: 1,
  kind: "usage",
  title: "제목",
  body: "본문",
  is_secret: false,
  author_id: "other",
  author_name: "김하늘",
  author_org: null,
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
};

function setup(
  options: { attachment?: unknown; post?: Record<string, unknown> | null } = {},
) {
  const fake = createQnaFake({
    tables: {
      qna_attachments: () => ({
        data:
          "attachment" in options
            ? options.attachment
            : { path: "u/1.pdf", original_name: "견적서.pdf", post_id: "p1" },
        error: null,
      }),
      qna_posts: () => ({
        data: "post" in options ? options.post : POST,
        error: null,
      }),
    },
  });
  state.db = fake.client;
  return fake;
}

beforeEach(() => setup());

const get = (token = true) =>
  callQna(app, "GET", `/api/qna/attachments/${ID}`, { token });

describe("GET /api/qna/attachments/:id", () => {
  test("로그인이 없으면 401", async () => {
    expect((await get(false)).status).toBe(401);
  });

  test("글에 붙은, 빼지 않은 첨부만 읽는다", async () => {
    const fake = setup();
    await get();
    const calls = fake.recorder.queries[0]?.calls ?? [];
    expect(calls).toContainEqual({ method: "eq", args: ["id", ID] });
    expect(calls).toContainEqual({
      method: "not",
      args: ["post_id", "is", null],
    });
    expect(calls).toContainEqual({ method: "is", args: ["detached_at", null] });
  });

  test("첨부가 없으면(대기, 뺀 것 포함) 404", async () => {
    setup({ attachment: null });
    const res = await get();
    expect(res.status).toBe(404);
  });

  test.each([
    ["삭제된 글", null],
    ["남의 비밀글", { ...POST, is_secret: true }],
    ["남의 숨김 글", { ...POST, hidden_at: "2026-12-04T00:00:00Z" }],
  ])("글이 %s 이면 404 이고 URL 을 만들지 않는다", async (_name, post) => {
    const fake = setup({ post });
    const res = await get();
    expect(res.status).toBe(404);
    expect(fake.bucket.createSignedUrl).not.toHaveBeenCalled();
  });

  test("본인의 비밀글 첨부는 열린다", async () => {
    setup({ post: { ...POST, is_secret: true, author_id: USER_ID } });
    expect((await get()).status).toBe(200);
  });

  test("60초 서명 URL 을 원래 파일 이름 내려받기로 주고 no-store", async () => {
    const fake = setup();
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.body).toEqual({ url: "https://signed.test/u/1.pdf" });
    expect(fake.bucket.createSignedUrl).toHaveBeenCalledWith("u/1.pdf", 60, {
      download: "견적서.pdf",
    });
  });

  test("서명 URL 을 못 만들면 500", async () => {
    const fake = setup();
    fake.bucket.createSignedUrl.mockResolvedValue({
      data: null,
      error: { message: "x" },
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await get()).status).toBe(500);
    spy.mockRestore();
  });
});
