import { QNA_UPLOAD_ERROR } from "@winning/shared/qna/uploads.js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { attachUploads } from "#api/_lib/qna/attachments.js";
import { createQnaFake, USER_ID } from "#api/_lib/qna/route.testkit.js";

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34];

interface PendingUpload {
  id: string;
  path: string;
  mime: string;
  byte_size: number;
}

const jpegRow: PendingUpload = {
  id: "a1",
  path: "x/1.jpg",
  mime: "image/jpeg",
  byte_size: 100,
};

function setup(
  rows: PendingUpload[],
  claimed: { path: string }[] = [{ path: "x/1.jpg" }],
) {
  const fake = createQnaFake({
    tables: {
      qna_attachments: (query) =>
        query.calls.some((call) => call.method === "update")
          ? { data: claimed, error: null }
          : { data: rows, error: null },
    },
  });
  fake.bucket.info.mockImplementation(async (path: string) => ({
    data: {
      size: rows.find((row) => row.path === path)?.byte_size,
      contentType: rows.find((row) => row.path === path)?.mime,
    },
    error: null,
  }));
  return fake;
}

function stubHead(bytes: number[], status = 206) {
  const spy = vi.fn(
    async () => new Response(new Uint8Array(bytes), { status }),
  );
  vi.stubGlobal("fetch", spy);
  return spy;
}

const run = (fake: ReturnType<typeof setup>, ids: string[]) =>
  attachUploads(fake.client as never, USER_ID, ids);

async function failure(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ProblemError);
  return error as ProblemError;
}

const updates = (fake: ReturnType<typeof setup>) =>
  fake.recorder.queries.filter((q) =>
    q.calls.some((c) => c.method === "update"),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("attachUploads", () => {
  test("첨부가 없으면 아무것도 읽지 않는다", async () => {
    const fake = setup([]);
    await run(fake, []);
    expect(fake.recorder.queries).toHaveLength(0);
  });

  test("내 것, 글에 안 붙은 것, 버리지 않은 것만 읽고 처음 8바이트를 Range 로 확인한다", async () => {
    const fake = setup([jpegRow]);
    const fetchSpy = stubHead(JPEG);

    await run(fake, ["a1"]);

    const calls = fake.recorder.queries[0]?.calls ?? [];
    expect(calls).toContainEqual({ method: "in", args: ["id", ["a1"]] });
    expect(calls).toContainEqual({ method: "eq", args: ["owner_id", USER_ID] });
    expect(calls).toContainEqual({ method: "is", args: ["post_id", null] });
    expect(calls).toContainEqual({
      method: "is",
      args: ["discarded_at", null],
    });
    expect(fake.bucket.info).toHaveBeenCalledWith("x/1.jpg");
    expect(fake.bucket.createSignedUrl).toHaveBeenCalledWith("x/1.jpg", 60);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://signed.test/x/1.jpg",
      expect.objectContaining({ headers: { Range: "bytes=0-7" } }),
    );
    expect(fake.bucket.remove).not.toHaveBeenCalled();
  });

  test("첫 바이트 읽기는 5초 안에 끝나야 하고 멈춘 읽기는 503 이다", async () => {
    const fake = setup([jpegRow]);
    const fetchSpy = vi.fn((_url: string, init?: RequestInit) =>
      init?.signal?.aborted
        ? Promise.reject(new DOMException("timeout", "TimeoutError"))
        : new Promise<Response>(() => undefined),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const timeoutSpy = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation(() => AbortSignal.abort());

    const error = await failure(run(fake, ["a1"]));

    expect(timeoutSpy).toHaveBeenCalledWith(5000);
    expect(error.status).toBe(503);
    expect(error.code).toBe(QNA_UPLOAD_ERROR.FILE_CHECK_UNAVAILABLE);
    timeoutSpy.mockRestore();
  });

  test.each([
    ["max-age=3600", true],
    ["max-age=61", true],
    ["public, max-age=86400", true],
    ["max-age=60", false],
    ["max-age=0", false],
    ["no-store", false],
  ])(
    "저장된 캐시 제어 %s 는 60초 넘으면(%s) 행을 차지하고 파일을 지운 뒤 400 FILE_CONTENT",
    async (cacheControl, rejected) => {
      const fake = setup([jpegRow]);
      fake.bucket.info.mockResolvedValue({
        data: { size: 100, contentType: "image/jpeg", cacheControl },
        error: null,
      });
      stubHead(JPEG);

      if (rejected) {
        const error = await failure(run(fake, ["a1"]));
        expect(error.status).toBe(400);
        expect(error.code).toBe(QNA_UPLOAD_ERROR.FILE_CONTENT);
        expect(updates(fake)).toHaveLength(1);
        expect(fake.bucket.remove).toHaveBeenCalledWith(["x/1.jpg"]);
      } else {
        await run(fake, ["a1"]);
        expect(updates(fake)).toHaveLength(0);
      }
    },
  );

  test("png 와 pdf 첫 바이트도 받는다", async () => {
    const png = setup([{ ...jpegRow, mime: "image/png" }]);
    stubHead(PNG);
    await run(png, ["a1"]);
    const pdf = setup([{ ...jpegRow, mime: "application/pdf" }]);
    stubHead(PDF);
    await run(pdf, ["a1"]);
    expect(updates(png)).toHaveLength(0);
    expect(updates(pdf)).toHaveLength(0);
  });

  test("찾지 못한 id 는 DB 함수(WC112)에 맡기고 넘어간다", async () => {
    const fake = setup([]);
    await run(fake, ["missing"]);
    expect(fake.bucket.info).not.toHaveBeenCalled();
  });

  test("첫 바이트가 신고 형식과 다르면 행을 먼저 차지하고 파일을 지운 뒤 400 FILE_CONTENT", async () => {
    const fake = setup([jpegRow]);
    stubHead(PNG);

    const error = await failure(run(fake, ["a1"]));

    expect(error.status).toBe(400);
    expect(error.code).toBe(QNA_UPLOAD_ERROR.FILE_CONTENT);
    expect(error.extra).toEqual({ attachmentId: jpegRow.id });
    const claim = updates(fake)[0]?.calls ?? [];
    expect(claim[0]?.method).toBe("update");
    expect(claim[0]?.args[0]).toMatchObject({
      discarded_at: expect.any(String),
    });
    expect(claim).toContainEqual({ method: "eq", args: ["owner_id", USER_ID] });
    expect(claim).toContainEqual({ method: "is", args: ["post_id", null] });
    expect(claim).toContainEqual({
      method: "is",
      args: ["discarded_at", null],
    });
    expect(fake.bucket.remove).toHaveBeenCalledWith(["x/1.jpg"]);
  });

  test("행을 차지하지 못했으면(이미 글에 붙음) 파일을 지우지 않는다", async () => {
    const fake = setup([jpegRow], []);
    stubHead(PNG);
    await failure(run(fake, ["a1"]));
    expect(fake.bucket.remove).not.toHaveBeenCalled();
  });

  test("Storage 크기나 형식이 행과 다르면 같은 방식으로 거절한다", async () => {
    const fake = setup([jpegRow]);
    fake.bucket.info.mockResolvedValue({
      data: { size: 999, contentType: "image/jpeg" },
      error: null,
    });
    const fetchSpy = stubHead(JPEG);
    const error = await failure(run(fake, ["a1"]));
    expect(error.code).toBe(QNA_UPLOAD_ERROR.FILE_CONTENT);
    expect(fake.bucket.remove).toHaveBeenCalledWith(["x/1.jpg"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("info 오류는 400 FILE_MISSING 이고 행도 파일도 건드리지 않는다", async () => {
    const fake = setup([jpegRow]);
    fake.bucket.info.mockResolvedValue({ data: null, error: { message: "x" } });
    const error = await failure(run(fake, ["a1"]));
    expect(error.status).toBe(400);
    expect(error.code).toBe(QNA_UPLOAD_ERROR.FILE_MISSING);
    expect(updates(fake)).toHaveLength(0);
    expect(fake.bucket.remove).not.toHaveBeenCalled();
  });

  test.each([
    [
      "fetch 가 던짐",
      () => vi.fn(async () => Promise.reject(new TypeError("net"))),
    ],
    ["HTTP 500", () => vi.fn(async () => new Response("x", { status: 500 }))],
  ])(
    "첫 바이트 읽기 실패(%s)는 503 이고 행도 파일도 건드리지 않는다",
    async (_name, make) => {
      const fake = setup([jpegRow]);
      vi.stubGlobal("fetch", make());
      const error = await failure(run(fake, ["a1"]));
      expect(error.status).toBe(503);
      expect(error.code).toBe(QNA_UPLOAD_ERROR.FILE_CHECK_UNAVAILABLE);
      expect(updates(fake)).toHaveLength(0);
      expect(fake.bucket.remove).not.toHaveBeenCalled();
    },
  );

  test("서명 URL 을 못 만들면 503 이다", async () => {
    const fake = setup([jpegRow]);
    fake.bucket.createSignedUrl.mockResolvedValue({
      data: null,
      error: { message: "x" },
    });
    const error = await failure(run(fake, ["a1"]));
    expect(error.status).toBe(503);
  });
});
