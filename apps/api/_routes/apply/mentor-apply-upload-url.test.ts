// POST /api/mentor-apply-upload-url: 증빙 파일 업로드 주소 발급. 인증 확인(소비 없음), 형식과 크기 1차 필터, 서버가 만드는 경로, problem 모양.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  type ApplyDbState,
  createApplyDbState,
  createFakeApplyDb,
} from "#api/_lib/mentor-application/fakeApplyDb.testkit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as ApplyDbState }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeApplyDb(kit.state),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { mentorApplyUploadUrl } from "#api/_routes/apply/mentor-apply-upload-url.js";

const app = createRootApp().route(
  "/api/mentor-apply-upload-url",
  mentorApplyUploadUrl,
);

const IP = { "x-forwarded-for": "203.0.113.9" };

// 발급 한도는 함수 인스턴스 메모리에 쌓이므로 테스트마다 다른 번호를 쓴다.
let counter = 0;
const nextPhone = () => `0101234${String(1000 + counter++)}`;

const request = async (
  body: unknown,
  headers: Record<string, string> = {
    "content-type": "application/json",
    ...IP,
  },
) => {
  const res = await app.request("/api/mentor-apply-upload-url", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), res };
};

const validBody = (phone = nextPhone()) => ({
  phone,
  fileName: "증빙.pdf",
  contentType: "application/pdf",
  size: 1000,
});

beforeEach(() => {
  kit.state = createApplyDbState();
  kit.state.verification = {
    id: "v1",
    verified_at: new Date().toISOString(),
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/mentor-apply-upload-url 성공", () => {
  test("서버가 만든 경로와 token, signedUrl 을 ok 없이 돌려주고 인증은 소비하지 않는다", async () => {
    const r = await request(validBody());

    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    expect(r.body.path).toMatch(/^\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.pdf$/);
    expect(r.body).toMatchObject({
      token: "tok",
      signedUrl: `https://storage.test/${r.body.path}`,
    });
    expect(kit.state.consumed).toEqual([]);
    expect(kit.state.events).not.toContain("consume");
  });

  test("MIME 이 비어 있어도 확장자가 맞으면 발급한다", async () => {
    const r = await request({ ...validBody(), contentType: "" });

    expect(r.status).toBe(200);
  });
});

describe("POST /api/mentor-apply-upload-url 앞단 검사", () => {
  test("JSON 이 아니면 415 invalid_content_type", async () => {
    const r = await request(validBody(), {
      "content-type": "text/plain",
      ...IP,
    });

    expect(r.status).toBe(415);
    expect(r.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(r.body).toMatchObject({ code: "invalid_content_type" });
  });

  test("본문이 객체가 아니면 400 invalid_payload", async () => {
    const r = await request([1]);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "invalid_payload" });
  });

  test("휴대폰 번호 형식이 틀리면 400 invalid_phone 이고 field 는 phone 이다", async () => {
    const r = await request({ ...validBody(), phone: "1" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "invalid_phone", field: "phone" });
  });

  test("x-forwarded-for 가 없으면 한도를 건너뛰지 않고 400 client_ip_missing 으로 막는다", async () => {
    const r = await request(validBody(), {
      "content-type": "application/json",
    });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "client_ip_missing" });
  });

  test("같은 번호의 연속 요청은 3초 안에 429 cooldown 과 남은 초를 준다", async () => {
    const phone = nextPhone();
    await request(validBody(phone));

    const r = await request(validBody(phone));

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      detail: "잠시 후 다시 시도해 주세요.",
      code: "cooldown",
    });
    expect(r.body.retry_after).toBeGreaterThan(0);
  });
});

describe("POST /api/mentor-apply-upload-url 휴대폰 인증", () => {
  test("인증이 없으면 403 phone_not_verified", async () => {
    kit.state.verification = null;

    const r = await request(validBody());

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "phone_not_verified" });
    expect(kit.state.signedPaths).toEqual([]);
  });

  test("30분이 지난 인증은 403 phone_verification_expired", async () => {
    kit.state.verification = {
      id: "v1",
      verified_at: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    };

    const r = await request(validBody());

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "phone_verification_expired" });
  });
});

describe("POST /api/mentor-apply-upload-url 파일 1차 필터", () => {
  test.each([
    [{ fileName: "" }, 400, "file_required"],
    [{ fileName: "증빙" }, 415, "file_type_not_allowed"],
    [{ fileName: "증빙.exe" }, 415, "file_type_not_allowed"],
    [{ contentType: "image/png" }, 415, "file_type_not_allowed"],
    [{ size: 0 }, 400, "invalid_payload"],
    [{ size: 50 * 1024 * 1024 + 1 }, 413, "file_too_large"],
  ])(
    "%j 는 %i %s 이고 field 는 proof_file 이다",
    async (patch, status, code) => {
      const r = await request({ ...validBody(), ...patch });

      expect(r.status).toBe(status);
      expect(r.body).toMatchObject({ code, field: "proof_file" });
      expect(kit.state.signedPaths).toEqual([]);
    },
  );
});

describe("POST /api/mentor-apply-upload-url 메서드", () => {
  test("GET 은 405 이고 Allow 는 POST 다", async () => {
    const res = await app.request("/api/mentor-apply-upload-url", {
      method: "GET",
    });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});
