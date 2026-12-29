import {
  QNA_UPLOAD_HOURLY_LIMIT,
  QNA_UPLOAD_RATE_SCOPE,
} from "@winning/shared/qna/uploads.js";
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

import { createRootApp } from "#api/_lib/hono/root.js";
import { qna } from "#api/_routes/qna/app.js";

const app = createRootApp().route("/api/qna", qna);

const ATTACHMENT_ID = "66666666-6666-4666-8666-666666666666";
const FILE = { fileName: "사진.JPG", mimeType: "image/jpeg", byteSize: 1000 };

function setup(
  options: {
    switch?: unknown;
    limited?: boolean;
    claimed?: unknown[];
    insertError?: { code: string } | null;
  } & QnaFakeOptions = {},
) {
  const fake = createQnaFake({
    tables: {
      app_settings: () => ({
        data: { value: "switch" in options ? options.switch : true },
        error: null,
      }),
      qna_attachments: (query) =>
        query.calls.some((call) => call.method === "update")
          ? { data: options.claimed ?? [{ path: "x/1.jpg" }], error: null }
          : options.insertError
            ? { data: null, error: options.insertError }
            : { data: { id: ATTACHMENT_ID }, error: null },
    },
    rpcs: {
      fn_take_ip_attempt: () =>
        options.limited
          ? { data: null, error: { code: "WC109" } }
          : { data: null, error: null },
    },
  });
  state.db = fake.client;
  return fake;
}

beforeEach(() => setup());

const post = (body: unknown = FILE, token = true) =>
  callQna(app, "POST", "/api/qna/upload-url", { token, body });

describe("POST /api/qna/upload-url", () => {
  test("로그인이 없으면 401", async () => {
    expect((await post(FILE, false)).status).toBe(401);
  });

  test("스위치가 닫혀 있으면 403 이고 URL 을 만들지 않는다", async () => {
    const fake = setup({ switch: false });
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "qna_board_closed" });
    expect(fake.bucket.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  test.each([
    ["허용하지 않는 형식", { ...FILE, mimeType: "image/gif" }, "qna_file_type"],
    ["확장자가 형식과 다름", { ...FILE, fileName: "a.png" }, "qna_file_type"],
    ["30MB 초과", { ...FILE, byteSize: 31457281 }, "qna_file_too_large"],
    ["생활기록부 이름", { ...FILE, fileName: "생기부.jpg" }, "qna_record_book"],
  ])("%s 이면 400 이고 URL 을 만들지 않는다", async (_name, body, code) => {
    const fake = setup();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code });
    expect(fake.bucket.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  test("한 시간 한도는 회원 id 를 키로 센다(IP 가 아니다)", async () => {
    const fake = setup();
    await post();
    expect(fake.recorder.rpcCalls).toContainEqual({
      name: "fn_take_ip_attempt",
      args: {
        p_scope: QNA_UPLOAD_RATE_SCOPE,
        p_ip: USER_ID,
        p_max: QNA_UPLOAD_HOURLY_LIMIT,
        p_window_seconds: 3600,
      },
    });
  });

  test("한도에 닿으면 429 UPLOAD_RATE_LIMITED 이고 URL 을 만들지 않는다", async () => {
    const fake = setup({ limited: true });
    const res = await post();
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: "qna_upload_rate_limited" });
    expect(fake.bucket.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  test("경로는 uuid 와 확장자뿐이라 회원 id 가 없고, 옵션 없이(upsert 끔) 서명 URL 을 만든다", async () => {
    const fake = setup();
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const path = res.body?.path as string;
    expect(path).toMatch(/^[0-9a-f-]{36}\.jpg$/);
    expect(path).not.toContain(USER_ID);
    expect(fake.buckets).toEqual(["qna-attachments"]);
    expect(fake.bucket.createSignedUploadUrl.mock.calls).toEqual([[path]]);
    expect(res.body).toEqual({
      attachmentId: ATTACHMENT_ID,
      path,
      token: "tok",
      signedUrl: `https://upload.test/${path}?token=tok`,
    });
  });

  test("대기 첨부 행을 회원 소유로 넣는다(원래 이름은 정리해서)", async () => {
    const fake = setup();
    await post({ ...FILE, fileName: "a/b\\사진.JPG" });
    const query = fake.recorder.queries.find(
      (q) => q.table === "qna_attachments",
    );
    expect(query?.calls[0]).toMatchObject({
      method: "insert",
      args: [
        {
          owner_id: USER_ID,
          original_name: "ab사진.JPG",
          mime: "image/jpeg",
          byte_size: 1000,
        },
      ],
    });
  });

  test("행 넣기가 실패하면 500 이고 로그에는 코드만 남는다", async () => {
    setup({ insertError: { code: "XX000" } });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await post()).status).toBe(500);
    spy.mockRestore();
  });
});

describe("DELETE /api/qna/uploads/:id", () => {
  const del = (token = true) =>
    callQna(app, "DELETE", `/api/qna/uploads/${ATTACHMENT_ID}`, { token });

  test("로그인이 없으면 401", async () => {
    expect((await del(false)).status).toBe(401);
  });

  test("내 대기 첨부를 먼저 차지하고 파일을 지운다. 스위치는 보지 않는다", async () => {
    const fake = setup({ switch: false });
    const res = await del();
    expect(res.status).toBe(204);
    const calls = fake.recorder.queries[0]?.calls ?? [];
    expect(calls[0]?.args[0]).toMatchObject({
      discarded_at: expect.any(String),
    });
    expect(calls).toContainEqual({ method: "eq", args: ["id", ATTACHMENT_ID] });
    expect(calls).toContainEqual({ method: "eq", args: ["owner_id", USER_ID] });
    expect(calls).toContainEqual({ method: "is", args: ["post_id", null] });
    expect(calls).toContainEqual({
      method: "is",
      args: ["discarded_at", null],
    });
    expect(fake.bucket.remove).toHaveBeenCalledWith(["x/1.jpg"]);
    expect(fake.recorder.queries.some((q) => q.table === "app_settings")).toBe(
      false,
    );
  });

  test("차지한 행이 없으면(남의 것, 이미 글에 붙음, 이미 버림) 404 이고 파일을 지우지 않는다", async () => {
    const fake = setup({ claimed: [] });
    const res = await del();
    expect(res.status).toBe(404);
    expect(fake.bucket.remove).not.toHaveBeenCalled();
  });

  test("파일 삭제가 실패해도 204 이고 오류는 로그에만 남는다", async () => {
    const fake = setup();
    fake.bucket.remove.mockResolvedValue({
      data: null,
      error: { message: "x" },
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await del()).status).toBe(204);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
