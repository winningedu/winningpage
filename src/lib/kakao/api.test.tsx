// 카카오 로그인 호출. 세션을 돌려주는 호출은 받은 세션을 브라우저에 심고 끝난다.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // api.post(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
  json:
    (fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => {
      const pending = Promise.resolve().then(() => fn(...args));
      return Object.assign(pending, {
        json: async (schema: { parse: (value: unknown) => unknown }) =>
          schema.parse(await pending),
      });
    },
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  setSession: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: mocks.json((...args) => mocks.get(...args)),
    post: mocks.json((...args) => mocks.post(...args)),
    delete: mocks.json((...args) => mocks.delete(...args)),
  },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { setSession: mocks.setSession } },
}));

import { ApiError } from "@/lib/http/client";
import {
  kakaoSignupExit,
  signUpWithKakao,
  useKakaoLinkLogin,
  useKakaoSessionExchange,
  useKakaoStart,
  useKakaoStatus,
  useKakaoUnlink,
} from "@/lib/kakao/api";

const SESSION = { access_token: "at", refresh_token: "rt", expires_at: 99 };

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.setSession.mockResolvedValue({ data: {}, error: null });
});

describe("카카오 시작", () => {
  it("intent 를 보내고 카카오 동의 화면 주소를 돌려준다", async () => {
    mocks.post.mockResolvedValue({ authorizeUrl: "https://kauth.example/a" });
    const { result } = renderHook(() => useKakaoStart(), { wrapper });

    let url = "";
    await act(async () => {
      url = await result.current.mutateAsync("login");
    });

    expect(url).toBe("https://kauth.example/a");
    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/start", {
      json: { intent: "login" },
    });
  });
});

describe("세션 교환", () => {
  it("교환한 세션을 브라우저에 심는다", async () => {
    mocks.post.mockResolvedValue({ session: SESSION });
    const { result } = renderHook(() => useKakaoSessionExchange(), {
      wrapper,
    });

    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/session");
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "at",
      refresh_token: "rt",
    });
  });

  it("세션을 심지 못하면 실패로 끝난다", async () => {
    mocks.post.mockResolvedValue({ session: SESSION });
    mocks.setSession.mockResolvedValue({
      data: {},
      error: new Error("bad session"),
    });
    const { result } = renderHook(() => useKakaoSessionExchange(), {
      wrapper,
    });

    await expect(
      act(async () => {
        await result.current.mutateAsync();
      }),
    ).rejects.toThrow("bad session");
  });
});

describe("카카오 가입 제출", () => {
  it("가입 본문을 보내고 세션을 심은 뒤 연결코드를 돌려준다", async () => {
    mocks.post.mockResolvedValue({
      session: SESSION,
      linkCode: "LC1",
      tenantName: null,
    });
    const body = {
      kind: "school-student" as const,
      student: { name: "김학생" },
    };

    const done = await signUpWithKakao(body as never);

    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/signup", {
      json: body,
    });
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "at",
      refresh_token: "rt",
    });
    expect(done).toEqual({ linkCode: "LC1", tenantName: null });
  });
});

describe("비밀번호 한 번 로그인", () => {
  it("비밀번호만 보내고 세션을 심은 뒤 연결 여부를 돌려준다", async () => {
    mocks.post.mockResolvedValue({ session: SESSION, linked: false });
    const { result } = renderHook(() => useKakaoLinkLogin(), { wrapper });

    let linked: boolean | undefined;
    await act(async () => {
      linked = await result.current.mutateAsync("pw1234!");
    });

    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/link-login", {
      json: { password: "pw1234!" },
    });
    expect(mocks.setSession).toHaveBeenCalled();
    expect(linked).toBe(false);
  });
});

describe("연결 상태와 해제", () => {
  it("해제가 끝나면 연결 상태를 다시 읽는다", async () => {
    mocks.get
      .mockResolvedValueOnce({ linked: true, hasPassword: true })
      .mockResolvedValueOnce({ linked: false, hasPassword: true });
    mocks.post.mockResolvedValue(undefined);
    const { result } = renderHook(
      () => ({ status: useKakaoStatus(true), unlink: useKakaoUnlink() }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.status.data?.linked).toBe(true));
    await act(async () => {
      await result.current.unlink.mutateAsync();
    });

    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/unlink");
    await waitFor(() => expect(result.current.status.data?.linked).toBe(false));
  });

  it("해제가 막히거나 이미 해제됐어도 연결 상태를 다시 읽는다", async () => {
    mocks.get
      .mockResolvedValueOnce({ linked: true, hasPassword: false })
      .mockResolvedValueOnce({ linked: true, hasPassword: true });
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "KAKAO_UNLINK_NEEDS_PASSWORD",
        detail: "x",
      }),
    );
    const { result } = renderHook(
      () => ({ status: useKakaoStatus(true), unlink: useKakaoUnlink() }),
      { wrapper },
    );

    await waitFor(() =>
      expect(result.current.status.data?.hasPassword).toBe(false),
    );
    await act(async () => {
      await result.current.unlink.mutateAsync().catch(() => {});
    });

    await waitFor(() =>
      expect(result.current.status.data?.hasPassword).toBe(true),
    );
  });

  it("꺼 두면 상태를 읽지 않는다", () => {
    renderHook(() => useKakaoStatus(false), { wrapper });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

describe("가입 제출 실패 갈래", () => {
  const problem = (status: number, code: string) =>
    new ApiError({ status, code, detail: "x" });

  it("임시 보관이 없거나 모드가 다르면 카카오부터 다시 한다", () => {
    expect(kakaoSignupExit(problem(401, "KAKAO_PENDING_MISSING"))).toBe(
      "expired",
    );
    expect(kakaoSignupExit(problem(409, "KAKAO_PENDING_MODE_MISMATCH"))).toBe(
      "expired",
    );
  });

  it("그사이 가입이 끝났으면 로그인으로 보낸다", () => {
    expect(kakaoSignupExit(problem(409, "KAKAO_ALREADY_SIGNED_UP"))).toBe(
      "signed_up",
    );
  });

  it("그 밖의 실패는 화면이 기존처럼 다룬다", () => {
    expect(kakaoSignupExit(problem(400, "REJECTED"))).toBeNull();
    expect(kakaoSignupExit(new Error("network"))).toBeNull();
  });
});
