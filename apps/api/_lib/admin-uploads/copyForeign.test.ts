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
