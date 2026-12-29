// 저장 때 다른 Supabase 프로젝트의 banners 이미지를 이 사이트 banners 로 복사하고 URL 을 바꾼다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { SECTIONS } from "#api/_lib/admin-sections/registry.js";
import { promoteForSave } from "#api/_lib/admin-uploads/promote.js";
import { createFakeStorage } from "#api/_lib/admin-uploads/storageTestKit.js";

const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));

const OTHER = "https://abcdefghij0123456789.supabase.co";
const foreign = (path: string) =>
  `${OTHER}/storage/v1/object/public/banners/${path}`;
const own = (path: string) =>
  `https://storage.test/storage/v1/object/public/banners/${path}`;

const image = (body = "png", contentType = "image/png") =>
  new Response(body, { headers: { "content-type": contentType } });

let fake: ReturnType<typeof createFakeStorage>;
const admin = () => ({ storage: fake.storage }) as never;
const save = <T>(payload: T) =>
  promoteForSave(admin(), SECTIONS.galleries, payload);
const uploads = () => fake.calls.filter((c) => c.op === "upload");

beforeEach(() => {
  fake = createFakeStorage();
  outbound.fetch.mockReset();
  outbound.fetch.mockImplementation(async () => image());
});

describe("다른 사이트 이미지 복사", () => {
  test("BlockNote JSON 과 HTML 안의 이미지를 한 번 복사하고 이 사이트 URL 로 바꾼다", async () => {
    const url = foreign("column-body/u1-a.png");
    const payload = {
      content_json: [{ type: "image", props: { url: `${url}?t=1` } }],
      content: `<img src="${url}">`,
    };

    const out = await save(payload);

    const expected = own("column-body/u1-a.png");
    expect(out).toEqual({
      content_json: [{ type: "image", props: { url: expected } }],
      content: `<img src="${expected}">`,
    });
    expect(payload.content).toContain(OTHER);
    expect(outbound.fetch.mock.calls).toEqual([
      [url, { direct: true, redirect: "error" }],
    ]);
    expect(uploads()).toEqual([
      {
        bucket: "banners",
        op: "upload",
        args: [
          "column-body/u1-a.png",
          { contentType: "image/png", upsert: false },
        ],
      },
    ]);
  });
});

describe("복사 대상이 아닌 값", () => {
  const OWN_HOST = "https://zzzzzzzzzz0123456789.supabase.co";
  const ownSupabase = `${OWN_HOST}/storage/v1/object/public/banners/admin/u1.png`;

  test("이 프로젝트의 이미지는 내려받지 않고 그대로 둔다", async () => {
    const storage = {
      from: () => ({
        getPublicUrl: (path: string) => ({
          data: {
            publicUrl: `${OWN_HOST}/storage/v1/object/public/banners/${path}`,
          },
        }),
      }),
    };
    const payload = { image_url: ownSupabase };

    const out = await promoteForSave(
      { storage } as never,
      SECTIONS.galleries,
      payload,
    );

    expect(out).toEqual(payload);
    expect(outbound.fetch).not.toHaveBeenCalled();
  });

  test("대상 URL 이 없으면 네트워크도 스토리지도 부르지 않는다", async () => {
    const payload = { content: own("column-body/a.png"), n: 1 };

    expect(await save(payload)).toBe(payload);
    expect(outbound.fetch).not.toHaveBeenCalled();
    expect(fake.calls).toHaveLength(0);
  });

  test.each([
    ["문서 파일", foreign("notice-files/u1-a.pdf")],
    ["확장자 없음", foreign("admin/u1")],
    ["상위 경로", foreign("admin/../u1.png")],
    ["빈 구간", foreign("admin//u1.png")],
    ["안전하지 않은 글자", foreign("admin/%2e%2e/u1.png")],
    [
      "20자가 아닌 ref",
      foreign("admin/u1.png").replace("9.supabase", ".supabase"),
    ],
  ])("%s 링크는 그대로 둔다", async (_name, url) => {
    const payload = { content: `<a href="${url}">x</a>` };

    expect(await save(payload)).toEqual(payload);
    expect(outbound.fetch).not.toHaveBeenCalled();
    expect(uploads()).toHaveLength(0);
  });
});

describe("복사할 폴더", () => {
  test("같은 폴더 필드가 없으면 첫 이미지 필드 폴더로 옮긴다", async () => {
    // galleries 의 업로드 필드 순서는 content(column-body), image_urls(admin) 이다.
    const out = await save({ content: foreign("faq-body/u1-a.png") });

    expect(out).toEqual({ content: own("column-body/u1-a.png") });
  });

  test("이미지 업로드 필드가 없는 섹션은 그대로 둔다", async () => {
    const payload = { content: foreign("admin/u1.png") };

    expect(
      await promoteForSave(admin(), SECTIONS.columnCategories, payload),
    ).toEqual(payload);
    expect(outbound.fetch).not.toHaveBeenCalled();
  });
});

describe("내려받은 이미지 검사", () => {
  const MB = 1024 * 1024;
  // column-body 필드 한도는 3MB 다.
  const content = foreign("column-body/u1-a.png");
  const tooBig = {
    name: "RouteParamError",
    message: "최대 3MB까지 업로드할 수 있습니다.",
  };

  /** 1MB 조각을 8개까지 내는 본문(한도 없이 읽는 구현도 멈추게 한다). 읽어 간 조각 수와 취소 여부를 남긴다. */
  function endless(headers: Record<string, string> = {}) {
    const seen = { pulls: 0, cancelled: false };
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (seen.pulls === 8) return controller.close();
          seen.pulls += 1;
          controller.enqueue(new Uint8Array(MB));
        },
        cancel() {
          seen.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const response = new Response(body, {
      headers: { "content-type": "image/png", ...headers },
    });
    return { seen, response };
  }

  test("content-type 의 매개변수는 떼고 비교하고 저장한다", async () => {
    outbound.fetch.mockResolvedValue(image("png", "Image/PNG; charset=x"));

    await save({ content });

    expect(uploads()[0]?.args[1]).toEqual({
      contentType: "image/png",
      upsert: false,
    });
  });

  test("확장자와 다른 형식이면 400 이고 올리지 않는다", async () => {
    outbound.fetch.mockResolvedValue(image("<html>", "text/html"));

    await expect(save({ content })).rejects.toMatchObject({
      name: "RouteParamError",
      message: "올릴 수 없는 파일 형식입니다.",
    });
    expect(uploads()).toHaveLength(0);
  });

  test("content-length 가 한도를 넘으면 본문을 읽지 않고 거절한다", async () => {
    const { seen, response } = endless({ "content-length": `${3 * MB + 1}` });
    outbound.fetch.mockResolvedValue(response);

    await expect(save({ content })).rejects.toMatchObject(tooBig);
    expect(seen).toEqual({ pulls: 0, cancelled: true });
    expect(uploads()).toHaveLength(0);
  });

  test.each([
    ["없는", {}],
    ["작게 속인", { "content-length": "10" }],
  ])(
    "content-length 가 %s 본문도 한도에서 읽기를 멈춘다",
    async (_n, headers) => {
      const { seen, response } = endless(headers as Record<string, string>);
      outbound.fetch.mockResolvedValue(response);

      await expect(save({ content })).rejects.toMatchObject(tooBig);
      expect(seen).toEqual({ pulls: 4, cancelled: true });
      expect(uploads()).toHaveLength(0);
    },
  );

  test("한 장이 어긋나면 정상 이미지도 올리지 않는다", async () => {
    outbound.fetch.mockImplementation(async (url: string) =>
      url.endsWith("bad.png") ? image("x", "image/gif") : image(),
    );

    await expect(
      save({
        image_urls: [foreign("admin/ok.png"), foreign("admin/bad.png")],
      }),
    ).rejects.toMatchObject({ name: "RouteParamError" });
    expect(uploads()).toHaveLength(0);
  });

  test("여러 장은 함께 내려받고 모두 받은 뒤에 올린다", async () => {
    const order: string[] = [];
    outbound.fetch.mockImplementation(async (url: string) => {
      order.push(`start ${url.slice(-5)}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      order.push(`end ${url.slice(-5)}, uploads ${uploads().length}`);
      return image();
    });

    await save({
      image_urls: [foreign("admin/a.png"), foreign("admin/b.png")],
    });

    expect(order).toEqual([
      "start a.png",
      "start b.png",
      "end a.png, uploads 0",
      "end b.png, uploads 0",
    ]);
    expect(uploads()).toHaveLength(2);
  });
});

describe("가져오지 못할 때", () => {
  const content = foreign("column-body/u1-a.png");
  const unavailable = {
    name: "ProblemError",
    status: 503,
    code: "UPLOAD_FOREIGN_UNAVAILABLE",
    message:
      "다른 사이트의 이미지를 가져오지 못했어요. 잠시 뒤 다시 저장해 주세요.",
  };

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  test.each([400, 404])(
    "원본이 %d 이면 그 URL 만 두고 저장을 계속한다",
    async (status) => {
      outbound.fetch.mockImplementation(async (url: string) =>
        url.endsWith("gone.png") ? new Response("{}", { status }) : image(),
      );
      const gone = foreign("admin/gone.png");

      const out = await save({
        image_urls: [gone, foreign("admin/ok.png")],
      });

      expect(out).toEqual({ image_urls: [gone, own("admin/ok.png")] });
      expect(uploads()).toHaveLength(1);
    },
  );

  test.each([
    ["500 응답", async () => new Response("", { status: 500 })],
    ["403 응답", async () => new Response("", { status: 403 })],
    [
      "시간 초과나 리다이렉트",
      async () => {
        throw new TypeError("fetch failed");
      },
    ],
    [
      "본문이 중간에 끊김",
      async () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(new Error("aborted"));
            },
          }),
          { headers: { "content-type": "image/png" } },
        ),
    ],
  ])("%s 이면 503 으로 저장을 멈춘다", async (_name, respond) => {
    outbound.fetch.mockImplementation(respond);

    await expect(save({ content })).rejects.toMatchObject(unavailable);
    expect(uploads()).toHaveLength(0);
  });

  test("올리기에 실패하고 도착지도 없으면 503", async () => {
    fake.failures.push({ op: "upload" });

    await expect(save({ content })).rejects.toMatchObject(unavailable);
  });

  test("이미 복사한 이미지를 다시 저장하면 그대로 끝난 것으로 본다", async () => {
    await save({ content });

    expect(await save({ content })).toEqual({
      content: own("column-body/u1-a.png"),
    });
    expect(fake.names("banners")).toEqual(["column-body/u1-a.png"]);
  });
});

describe("URL 경계", () => {
  const a = foreign("admin/a.png");
  const b = foreign("admin/b.png");
  const ownA = own("admin/a.png");
  const ownB = own("admin/b.png");

  test.each([
    ["마크다운 괄호", `![](${a})![](${b}?t=1)`, `![](${ownA})![](${ownB})`],
    ["붙어 있는 URL", `${a}${b}`, `${ownA}${ownB}`],
    ["쿼리 뒤에 붙은 URL", `${a}?t=1${b}`, `${ownA}${ownB}`],
    ["CSS url()", `url(${a}), url('${b}')`, `url(${ownA}), url('${ownB}')`],
    [
      "문자열로 담긴 JSON",
      JSON.stringify(JSON.stringify({ a, b })),
      JSON.stringify(JSON.stringify({ a: ownA, b: ownB })),
    ],
  ])("%s", async (_name, content, expected) => {
    expect(await save({ content })).toEqual({ content: expected });
  });
});
