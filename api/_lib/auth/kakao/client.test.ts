// 카카오 REST 호출. fetch 를 바꿔 끼워 요청 모양과 실패 처리를 본다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { hashKakaoId } from "#api/_lib/auth/kakao/audit.js";
import {
  authorizeUrl,
  exchangeCode,
  fetchKakaoUser,
  unlinkKakaoUser,
  unlinkKakaoUserBestEffort,
} from "#api/_lib/auth/kakao/client.js";

const fetchMock = vi.fn();
let errors: ReturnType<typeof vi.spyOn>;

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function lastCall(): { url: string; init: RequestInit } {
  const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
  return { url: String(url), init: init as RequestInit };
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("KAKAO_REST_API_KEY", "rest-key");
  vi.stubEnv("KAKAO_CLIENT_SECRET", "client-secret");
  vi.stubEnv("KAKAO_ADMIN_KEY", "admin-key");
  vi.stubEnv("PUBLIC_SITE_URL", "https://www.winningedu.com");
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("authorizeUrl", () => {
  test("client_id, redirect_uri(사이트 주소), response_type=code, state 를 싣는다", () => {
    const url = new URL(authorizeUrl("nonce-1"));
    expect(url.origin + url.pathname).toBe(
      "https://kauth.kakao.com/oauth/authorize",
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "rest-key",
      redirect_uri: "https://www.winningedu.com/api/auth/kakao/callback",
      response_type: "code",
      state: "nonce-1",
    });
  });
});

describe("exchangeCode", () => {
  test("폼으로 코드와 client_secret 을 보내고 access_token 을 준다", async () => {
    fetchMock.mockResolvedValue(
      reply(200, { access_token: "kakao-at", token_type: "bearer" }),
    );

    await expect(exchangeCode("code-1")).resolves.toBe("kakao-at");

    const { url, init } = lastCall();
    expect(url).toBe("https://kauth.kakao.com/oauth/token");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toContain(
      "application/x-www-form-urlencoded",
    );
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      grant_type: "authorization_code",
      client_id: "rest-key",
      redirect_uri: "https://www.winningedu.com/api/auth/kakao/callback",
      code: "code-1",
      client_secret: "client-secret",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test.each([
    ["400", reply(400, { error: "invalid_grant" })],
    ["토큰 없음", reply(200, { token_type: "bearer" })],
  ])("%s 이면 던진다", async (_name, response) => {
    fetchMock.mockResolvedValue(response);
    await expect(exchangeCode("code-1")).rejects.toThrow();
  });

  test("네트워크 오류도 던진다", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(exchangeCode("code-1")).rejects.toThrow();
  });
});

describe("fetchKakaoUser", () => {
  test("Bearer 토큰으로 /v2/user/me 를 읽고 회원번호와 계정 정보를 준다", async () => {
    fetchMock.mockResolvedValue(
      reply(200, {
        id: 4012345678,
        kakao_account: { email: "kid@example.com", is_email_verified: true },
      }),
    );

    const user = await fetchKakaoUser("kakao-at");

    expect(user).toEqual({
      kakaoId: 4012345678,
      account: { email: "kid@example.com", is_email_verified: true },
    });
    const { url, init } = lastCall();
    expect(url).toBe("https://kapi.kakao.com/v2/user/me");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer kakao-at",
    );
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test("kakao_account 가 없으면 빈 계정이다", async () => {
    fetchMock.mockResolvedValue(reply(200, { id: 7 }));
    await expect(fetchKakaoUser("at")).resolves.toEqual({
      kakaoId: 7,
      account: {},
    });
  });

  test.each([
    ["안전한 정수가 아닌 회원번호", reply(200, { id: 2 ** 53 })],
    ["음수 회원번호", reply(200, { id: -1 })],
    ["회원번호 없음", reply(200, {})],
    ["401", reply(401, { code: -401 })],
  ])("%s 는 던진다", async (_name, response) => {
    fetchMock.mockResolvedValue(response);
    await expect(fetchKakaoUser("at")).rejects.toThrow();
  });
});

describe("unlinkKakaoUser", () => {
  test("관리자 키(KakaoAK)와 회원번호로 연결을 끊는다", async () => {
    fetchMock.mockResolvedValue(reply(200, { id: 4012345678 }));

    await unlinkKakaoUser(4012345678);

    const { url, init } = lastCall();
    expect(url).toBe("https://kapi.kakao.com/v1/user/unlink");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "KakaoAK admin-key",
    );
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      target_id_type: "user_id",
      target_id: "4012345678",
    });
  });

  test("실패하면 던진다", async () => {
    fetchMock.mockResolvedValue(reply(400, { code: -101 }));
    await expect(unlinkKakaoUser(1)).rejects.toThrow();
  });

  test("best effort 는 끊으면 true", async () => {
    fetchMock.mockResolvedValue(reply(200, { id: 4012345678 }));
    await expect(unlinkKakaoUserBestEffort(4012345678, "[test]")).resolves.toBe(
      true,
    );
  });

  test("best effort 는 실패해도 던지지 않고 false, 로그에는 회원번호 원문 대신 HMAC 을 남긴다", async () => {
    vi.stubEnv("KAKAO_SIGNING_SECRET", "s".repeat(44));
    fetchMock.mockResolvedValue(reply(500, {}));
    await expect(unlinkKakaoUserBestEffort(4012345678, "[test]")).resolves.toBe(
      false,
    );
    const line = errors.mock.calls
      .map((call: unknown[]) => call.map(String).join(" "))
      .join("\n");
    expect(line).toContain(`kakao_id_hash=${hashKakaoId(4012345678)}`);
    expect(line).not.toContain("4012345678");
  });

  test("best effort 는 관리자 키가 없어도 던지지 않는다", async () => {
    vi.stubEnv("KAKAO_ADMIN_KEY", "");
    await expect(unlinkKakaoUserBestEffort(5, "[test]")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
