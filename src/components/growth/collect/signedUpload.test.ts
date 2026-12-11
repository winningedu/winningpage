import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ put: vi.fn() }));

vi.mock("ky", () => ({ default: { put: mocks.put } }));

import { uploadToSignedUrl } from "@/components/growth/collect/signedUpload";

const SIGNED =
  "https://example.supabase.co/storage/v1/object/upload/sign/growth-uploads/u1/f1.pdf?token=tok";
const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });

beforeEach(() => {
  mocks.put.mockReset();
});

describe("uploadToSignedUrl", () => {
  test("서명 URL 로 파일을 multipart 로 올린다(이름 없는 파트가 파일, 파일 MIME 을 유지)", async () => {
    mocks.put.mockResolvedValue(new Response("{}"));
    expect(await uploadToSignedUrl(SIGNED, pdf)).toEqual({ error: null });
    expect(mocks.put).toHaveBeenCalledTimes(1);
    const [url, options] = mocks.put.mock.calls[0] as [
      string,
      { body: FormData; headers: Record<string, string>; retry: number },
    ];
    expect(url).toBe(SIGNED);
    expect(options.body.get("")).toBeInstanceOf(File);
    expect((options.body.get("") as File).type).toBe("application/pdf");
    expect(options.body.get("cacheControl")).toBe("3600");
    expect(options.headers["x-upsert"]).toBe("false");
    expect(options.retry).toBe(0);
  });

  test("서버가 거절하거나 네트워크가 끊기면 error 로 돌려주고 던지지 않는다", async () => {
    const failure = new Error("403");
    mocks.put.mockRejectedValue(failure);
    expect(await uploadToSignedUrl(SIGNED, pdf)).toEqual({ error: failure });
  });
});
