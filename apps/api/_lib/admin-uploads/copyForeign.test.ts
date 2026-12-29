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
