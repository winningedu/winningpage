// 비밀번호 없는 세션 발급의 호출 순서를 고정한다: getUserById, generateLink(magiclink), 새 클라이언트(요청자 IP)에서 verifyOtp(token_hash).

import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  events: [] as string[],
  createClient: vi.fn(),
  verifyOtp: vi.fn(),
  excluded: vi.fn(),
}));

vi.mock("#api/_lib/auth/kakao/links.js", () => ({
  isKakaoExcluded: (...args: unknown[]) => {
    state.events.push("isKakaoExcluded");
    return state.excluded(...args);
  },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    state.events.push("createClient");
    state.createClient(...args);
    return {
      auth: {
        verifyOtp: (input: unknown) => {
          state.events.push("verifyOtp");
          return state.verifyOtp(input);
        },
      },
    };
  },
}));

import type { SupabaseClient } from "@supabase/supabase-js";
import { issueSession } from "#api/_lib/auth/kakao/session.js";

const getUserById = vi.fn();
const generateLink = vi.fn();
const admin = {
  auth: {
    admin: {
      getUserById: (id: string) => {
        state.events.push("getUserById");
        return getUserById(id);
      },
      generateLink: (input: unknown) => {
        state.events.push("generateLink");
        return generateLink(input);
      },
    },
    verifyOtp: vi.fn(),
  },
} as unknown as SupabaseClient;

beforeEach(() => {
  vi.clearAllMocks();
  state.events.length = 0;
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54421");
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
  getUserById.mockResolvedValue({
    data: { user: { id: "u1", email: "kid@example.com" } },
    error: null,
  });
  state.excluded.mockResolvedValue(false);
  generateLink.mockResolvedValue({
    data: { properties: { hashed_token: "hash-1" }, user: { id: "u1" } },
    error: null,
  });
  state.verifyOtp.mockResolvedValue({
    data: {
      session: { access_token: "at", refresh_token: "rt", expires_at: 1234 },
      user: { id: "u1" },
    },
    error: null,
  });
});

describe("issueSession", () => {
  test("이메일을 읽고 매직링크 토큰을 만든 뒤 요청자 IP 를 실은 새 클라이언트에서 세션으로 바꾼다", async () => {
    const session = await issueSession(admin, "u1", "203.0.113.7");

    expect(session).toEqual({
      access_token: "at",
      refresh_token: "rt",
      expires_at: 1234,
    });
    expect(state.events).toEqual([
      "getUserById",
      "isKakaoExcluded",
      "generateLink",
      "createClient",
      "verifyOtp",
    ]);
    expect(getUserById).toHaveBeenCalledWith("u1");
    expect(generateLink).toHaveBeenCalledWith({
      type: "magiclink",
      email: "kid@example.com",
    });
    expect(state.createClient).toHaveBeenCalledWith(
      "http://127.0.0.1:54421",
      "sb_secret_test",
      expect.objectContaining({
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { "Sb-Forwarded-For": "203.0.113.7" } },
      }),
    );
    expect(state.verifyOtp).toHaveBeenCalledWith({
      token_hash: "hash-1",
      type: "email",
    });
    // 캐시된 관리자 클라이언트에서는 verifyOtp 를 부르지 않는다.
    expect(
      (admin.auth as unknown as { verifyOtp: ReturnType<typeof vi.fn> })
        .verifyOtp,
    ).not.toHaveBeenCalled();
  });

  test("사용자를 못 찾으면 던지고 토큰을 만들지 않는다", async () => {
    getUserById.mockResolvedValue({
      data: { user: null },
      error: { status: 404 },
    });
    await expect(issueSession(admin, "u1", "1.2.3.4")).rejects.toThrow();
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("정지된 회원(banned_until 이 미래)이면 던지고 토큰을 만들지 않는다", async () => {
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: "u1",
          email: "kid@example.com",
          banned_until: new Date(Date.now() + 60_000).toISOString(),
        },
      },
      error: null,
    });
    await expect(issueSession(admin, "u1", "1.2.3.4")).rejects.toThrow(
      "banned",
    );
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("정지가 끝났으면(banned_until 이 과거) 발급한다", async () => {
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: "u1",
          email: "kid@example.com",
          banned_until: new Date(Date.now() - 60_000).toISOString(),
        },
      },
      error: null,
    });
    await expect(issueSession(admin, "u1", "1.2.3.4")).resolves.toMatchObject({
      access_token: "at",
    });
  });

  test("선생님이나 관리자면 던지고 토큰을 만들지 않는다", async () => {
    state.excluded.mockResolvedValue(true);
    await expect(issueSession(admin, "u1", "1.2.3.4")).rejects.toThrow(
      "not a kakao target",
    );
    expect(state.excluded).toHaveBeenCalledWith(admin, "u1");
    expect(generateLink).not.toHaveBeenCalled();
  });

  test("매직링크 토큰이 없으면 던지고 verifyOtp 를 부르지 않는다", async () => {
    generateLink.mockResolvedValue({ data: { properties: null }, error: null });
    await expect(issueSession(admin, "u1", "1.2.3.4")).rejects.toThrow();
    expect(state.verifyOtp).not.toHaveBeenCalled();
  });

  test.each([
    [
      "verifyOtp 오류",
      { data: { session: null }, error: { status: 403, code: "otp_expired" } },
    ],
    ["세션 없음", { data: { session: null }, error: null }],
    [
      "만료 시각 없음",
      {
        data: { session: { access_token: "at", refresh_token: "rt" } },
        error: null,
      },
    ],
  ])("%s 이면 던진다", async (_name, result) => {
    state.verifyOtp.mockResolvedValue(result);
    await expect(issueSession(admin, "u1", "1.2.3.4")).rejects.toThrow();
  });
});
