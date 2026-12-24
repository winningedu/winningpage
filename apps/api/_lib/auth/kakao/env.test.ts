// 카카오 로그인 서버 설정. 값이 없으면 기본값 없이 500 INTERNAL_ERROR 이고 로그에 변수 이름을 남긴다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callbackUrl,
  requireEnv,
  signingSecret,
  siteOrigin,
} from "#api/_lib/auth/kakao/env.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function thrown(run: () => unknown): ProblemError {
  try {
    run();
  } catch (error) {
    if (error instanceof ProblemError) return error;
    throw error;
  }
  throw new Error("던지지 않았다");
}

describe("requireEnv", () => {
  test("값이 있으면 그대로 준다", () => {
    vi.stubEnv("KAKAO_REST_API_KEY", " rest-key ");
    expect(requireEnv("KAKAO_REST_API_KEY")).toBe("rest-key");
  });

  test.each([
    "KAKAO_REST_API_KEY",
    "KAKAO_CLIENT_SECRET",
    "KAKAO_ADMIN_KEY",
  ] as const)(
    "%s 가 없으면 500 INTERNAL_ERROR 이고 로그에 이름을 남긴다",
    (name) => {
      vi.stubEnv(name, "");
      const error = thrown(() => requireEnv(name));
      expect(error.status).toBe(500);
      expect(error.code).toBe("INTERNAL_ERROR");
      expect(String(errors.mock.calls[0]?.[0])).toContain(name);
    },
  );
});

describe("signingSecret", () => {
  test("32자 이상이면 준다", () => {
    vi.stubEnv("KAKAO_SIGNING_SECRET", "s".repeat(32));
    expect(signingSecret()).toBe("s".repeat(32));
  });

  test.each([
    ["없음", ""],
    ["31자", "s".repeat(31)],
  ])("%s 이면 500 이고 로그에 이름을 남긴다", (_name, value) => {
    vi.stubEnv("KAKAO_SIGNING_SECRET", value);
    expect(thrown(() => signingSecret()).status).toBe(500);
    expect(String(errors.mock.calls[0]?.[0])).toContain("KAKAO_SIGNING_SECRET");
  });
});

describe("siteOrigin, callbackUrl", () => {
  test("PUBLIC_SITE_URL 의 origin 을 쓴다(경로는 버린다)", () => {
    vi.stubEnv("PUBLIC_SITE_URL", "https://www.winningedu.com/some/path");
    vi.stubEnv("VITE_SITE_URL", "https://other.example");
    expect(siteOrigin()).toBe("https://www.winningedu.com");
    expect(callbackUrl()).toBe(
      "https://www.winningedu.com/api/auth/kakao/callback",
    );
  });

  test("PUBLIC_SITE_URL 이 없으면 VITE_SITE_URL 을 쓴다", () => {
    vi.stubEnv("PUBLIC_SITE_URL", "");
    vi.stubEnv("VITE_SITE_URL", "https://www.schoolmentor.kr");
    expect(siteOrigin()).toBe("https://www.schoolmentor.kr");
  });

  test.each([
    ["둘 다 없음", ""],
    ["주소가 아님", "not a url"],
  ])("%s 이면 500 이고 요청 Host 로 대신하지 않는다", (_name, value) => {
    vi.stubEnv("PUBLIC_SITE_URL", value);
    vi.stubEnv("VITE_SITE_URL", "");
    expect(thrown(() => siteOrigin()).status).toBe(500);
    expect(String(errors.mock.calls[0]?.[0])).toContain("PUBLIC_SITE_URL");
  });
});
