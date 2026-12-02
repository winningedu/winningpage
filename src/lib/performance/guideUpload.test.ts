// uploadGuidePhotos: 장당 서버가 발급한 서명 URL 로 바이트를 직접 올리고, 실패하면 이번 시도에 만든 첨부를 모두 회수한다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/components/growth/collect/signedUpload", () => ({
  uploadToSignedUrl: mocks.upload,
}));
vi.mock("../http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../http/client")>()),
  api: { post: mocks.post },
}));

import { uploadGuidePhotos } from "./guideUpload";

const file = (name: string) => new File(["x"], name, { type: "image/png" });

function serverAnswers() {
  let count = 0;
  mocks.post.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "performance/upload-url") {
        count += 1;
        return {
          attachmentId: `att-${count}`,
          bucket: "performance-guides",
          path: `u/s/${count}.png`,
          token: `tok-${count}`,
          signedUrl: `https://storage.test/sign/${count}`,
          expiresAt: "2030-01-01T00:00:00Z",
        };
      }
      return { ok: true };
    },
  }));
}

const params = (files: File[]) => ({
  accessToken: "access",
  sessionId: "3f2a9c1e-5b7d-4e8a-9c3b-1a2b3c4d5e6f",
  files,
});

beforeEach(() => {
  mocks.post.mockReset();
  mocks.upload.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("uploadGuidePhotos", () => {
  test("장마다 토큰을 받고 서버가 준 signedUrl 로 파일을 올려 attachmentId 를 순서대로 돌려준다", async () => {
    serverAnswers();
    mocks.upload.mockResolvedValue({ error: null });
    const [a, b] = [file("a.png"), file("b.png")];

    const ids = await uploadGuidePhotos(params([a, b]));

    expect(ids).toEqual(["att-1", "att-2"]);
    expect(mocks.upload.mock.calls).toEqual([
      ["https://storage.test/sign/1", a],
      ["https://storage.test/sign/2", b],
    ]);
  });

  test("올리기가 실패하면 문구를 달아 던지고 이미 만든 첨부를 모두 회수한다", async () => {
    serverAnswers();
    mocks.upload
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: new Error("put failed") });

    await expect(
      uploadGuidePhotos(params([file("a.png"), file("b.png")])),
    ).rejects.toMatchObject({
      userMessage: "사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요.",
    });

    const discards = mocks.post.mock.calls
      .filter(([path]) => path === "performance/discard-attachment")
      .map(([, init]) => init.json.attachmentId);
    expect(discards).toEqual(["att-1", "att-2"]);
  });
});
