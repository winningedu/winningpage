// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  json: vi.fn(),
  signUp: vi.fn(async (_args: unknown) => ({ error: null })),
  signInWithOtp: vi.fn(async (_args: unknown) => ({ error: null })),
  signOut: vi.fn(async () => ({ error: null })),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: mocks.signOut,
      signUp: mocks.signUp,
      signInWithOtp: mocks.signInWithOtp,
    },
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ApiError: (await importOriginal<typeof import("@/lib/http/client")>())
    .ApiError,
  api: {
    post: (...args: unknown[]) => {
      mocks.post(...args);
      return { json: mocks.json };
    },
  },
}));

import {
  EMAIL_STATE_ERROR,
  EMAIL_STATE_RATE_LIMITED_MESSAGE,
} from "@winning/shared/signup/email-state.js";
import { ApiError } from "@/lib/http/client";
import { MESSAGES, sendSignupEmailCode } from "@/lib/signupEmailAuth";

const send = () =>
  sendSignupEmailCode({
    email: "a@example.com",
    name: "홍길동",
    memberType: "student",
  });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sendSignupEmailCode 이메일 상태 조회", () => {
  test("이메일을 email-state 라우트로 보내 상태를 받는다", async () => {
    mocks.json.mockResolvedValue({ state: "available" });

    const result = await send();

    expect(mocks.post).toHaveBeenCalledWith("signup/email-state", {
      json: { email: "a@example.com" },
    });
    expect(result).toMatchObject({ state: "available", mode: "signup" });
    expect(mocks.signUp).toHaveBeenCalledTimes(1);
  });

  test("이미 가입한 이메일(taken)이면 세션을 끊지도 메일을 보내지도 않는다", async () => {
    mocks.json.mockResolvedValue({ state: "taken" });

    expect(await send()).toEqual({ state: "taken" });

    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect(mocks.signInWithOtp).not.toHaveBeenCalled();
  });

  test("인증을 마친 중단 계정(resumable_verified)은 OTP 로 이어간다", async () => {
    mocks.json.mockResolvedValue({ state: "resumable_verified" });

    expect(await send()).toMatchObject({
      state: "resumable_verified",
      mode: "email",
      resumed: true,
    });

    expect(mocks.signInWithOtp).toHaveBeenCalledTimes(1);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });

  test("인증 전 중단 계정(resumable_unverified)은 signUp 을 다시 불러 이어간다", async () => {
    mocks.json.mockResolvedValue({ state: "resumable_unverified" });

    expect(await send()).toMatchObject({
      state: "resumable_unverified",
      mode: "signup",
      resumed: true,
    });
  });

  test("상태 조회가 실패하면 서버 문구를 error 로 돌려주고 메일은 보내지 않는다", async () => {
    mocks.json.mockRejectedValue(new Error("네트워크에 연결하지 못했어요."));

    const result = await send();

    expect(result.error?.message).toBe("네트워크에 연결하지 못했어요.");
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  test("IP 당 한도 429 는 문구가 비어 와도 횟수 초과 안내를 보여 주고 메일은 보내지 않는다", async () => {
    mocks.json.mockRejectedValue(
      new ApiError({
        status: 429,
        code: EMAIL_STATE_ERROR.RATE_LIMITED,
        detail: "",
      }),
    );

    const result = await send();

    expect(result.error?.message).toBe(EMAIL_STATE_RATE_LIMITED_MESSAGE);
    expect(result.error?.message).not.toBe(MESSAGES.checkFailed);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });

  test("읽을 수 있는 문구가 없는 실패는 중복확인 안내로 바꾼다", async () => {
    mocks.json.mockRejectedValue(new Error(""));

    const result = await send();

    expect(result.error?.message).toBe(
      "이메일 중복확인 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.",
    );
  });
});
