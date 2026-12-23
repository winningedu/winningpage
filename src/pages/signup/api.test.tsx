// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { CompleteProfileBody } from "@winning/shared/signup/complete-profile.js";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useCompleteSignupProfile,
  useKakaoCompleteProfile,
  useProfileRegistered,
  useSignupWelcome,
} from "@/pages/signup/api";

const getSession = vi.fn();
const setSession = vi.fn();
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      setSession: (...args: unknown[]) => setSession(...args),
    },
  },
}));

// Node 의 Request 는 상대 URL 을 해석하지 못한다. 브라우저처럼 문서 주소를 기준으로 풀어 준다.
function stubBrowserRequest() {
  const NodeRequest = Request;
  vi.stubGlobal(
    "Request",
    class extends NodeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string" ? new URL(input, location.href) : input,
          init,
        );
      }
    },
  );
}

function stubFetch(respond: () => Response | Promise<Response>) {
  const spy = vi.fn(async (_request: Request) => respond());
  vi.stubGlobal("fetch", spy);
  return spy;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
);

async function check() {
  const { result } = renderHook(() => useProfileRegistered(), { wrapper });
  return result.current();
}

beforeEach(() => {
  getSession.mockResolvedValue({
    data: { session: { user: { id: "u1" }, access_token: "access" } },
  });
  stubBrowserRequest();
});

afterEach(() => {
  vi.unstubAllGlobals();
  getSession.mockReset();
});

describe("useProfileRegistered", () => {
  it("이메일과 member_type 이 모두 있으면 이미 가입한 계정이다", async () => {
    const spy = stubFetch(() =>
      json({ email: "a@b.co", memberType: "student" }),
    );

    expect(await check()).toBe(true);

    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe(
      "/api/signup/profile-status",
    );
    expect(request?.method).toBe("GET");
    expect(request?.headers.get("authorization")).toBe("Bearer access");
  });

  it("둘 중 하나라도 비어 있으면 가입 전이다", async () => {
    stubFetch(() => json({ email: "a@b.co", memberType: null }));
    expect(await check()).toBe(false);

    stubFetch(() => json({ email: null, memberType: null }));
    expect(await check()).toBe(false);
  });

  it("읽기에 실패해도 막지 않고 가입 전으로 본다", async () => {
    stubFetch(() => new Response("", { status: 500 }));
    expect(await check()).toBe(false);
  });
});

const PROFILE: CompleteProfileBody = {
  name: "홍길동",
  username: "a@example.com",
  phone: "01012345678",
  email: "a@example.com",
  region: "서울",
  schoolType: "N수생",
  schoolName: "",
  memberType: "student",
  termsServiceAgreed: true,
  privacyRequiredAgreed: true,
  identityRequiredAgreed: true,
  privacyOptionalAgreed: false,
  marketingAgreed: false,
  adsAgreed: false,
};

const problem = (status: number, code: string, detail: string) =>
  new Response(
    JSON.stringify({ type: "about:blank", title: "x", status, detail, code }),
    { status, headers: { "content-type": "application/problem+json" } },
  );

describe("useCompleteSignupProfile", () => {
  async function complete() {
    const { result } = renderHook(() => useCompleteSignupProfile(), {
      wrapper,
    });
    let value: Awaited<ReturnType<typeof result.current.mutateAsync>> | null =
      null;
    await act(async () => {
      value = await result.current.mutateAsync(PROFILE);
    });
    return value;
  }

  it("본문을 POST 로 보내고 연결코드를 돌려받는다", async () => {
    const bodies: unknown[] = [];
    const spy = vi.fn(async (request: Request) => {
      bodies.push(await request.clone().json());
      return json({ linkCode: "LINK1" });
    });
    vi.stubGlobal("fetch", spy);

    expect(await complete()).toEqual({ kind: "done", linkCode: "LINK1" });

    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe(
      "/api/signup/complete-profile",
    );
    expect(request?.headers.get("authorization")).toBe("Bearer access");
    expect(bodies[0]).toEqual(PROFILE);
  });

  it("서버가 가입을 거절하면 RPC 가 raise 한 문구를 message 로 돌려준다", async () => {
    stubFetch(() => problem(400, "SIGNUP_PROFILE_REJECTED", "duplicate_email"));
    expect(await complete()).toEqual({
      kind: "rejected",
      message: "duplicate_email",
    });
  });

  it("로그인 세션이 없으면 not_authenticated 로 돌려준다", async () => {
    stubFetch(() => problem(401, "UNAUTHENTICATED", "로그인이 필요합니다."));
    expect(await complete()).toEqual({
      kind: "rejected",
      message: "not_authenticated",
    });
  });

  it("저장 결과를 읽을 수 없으면 unreadable 이다", async () => {
    stubFetch(() =>
      problem(500, "SIGNUP_PROFILE_RESULT_UNREADABLE", "읽을 수 없어요."),
    );
    expect(await complete()).toEqual({
      kind: "unreadable",
      message: "읽을 수 없어요.",
    });
  });

  it("그 밖의 실패는 서버 문구를 message 로 돌려준다", async () => {
    stubFetch(() =>
      problem(500, "INTERNAL_ERROR", "잠시 후 다시 시도해 주세요."),
    );
    expect(await complete()).toEqual({
      kind: "rejected",
      message: "잠시 후 다시 시도해 주세요.",
    });
  });
});

describe("useSignupWelcome", () => {
  it("본문 없이 POST 로 부르고 토큰을 싣는다", async () => {
    const spy = stubFetch(() =>
      json({ skipped: false, send: "sent", grantedCount: 2 }),
    );
    const { result } = renderHook(() => useSignupWelcome(), { wrapper });

    let value: unknown = null;
    await act(async () => {
      value = await result.current.mutateAsync();
    });

    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe("/api/signup-welcome");
    expect(request?.method).toBe("POST");
    expect(request?.headers.get("authorization")).toBe("Bearer access");
    expect(value).toMatchObject({ skipped: false, send: "sent" });
  });

  it("실패해도 화면에는 올리지 않고 콘솔에만 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(() => problem(500, "INTERNAL_ERROR", "처리하지 못했어요."));
    const { result } = renderHook(() => useSignupWelcome(), { wrapper });

    await act(async () => {
      result.current.mutate();
    });

    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    log.mockRestore();
  });
});

describe("useKakaoCompleteProfile", () => {
  async function complete() {
    const { result } = renderHook(() => useKakaoCompleteProfile(), {
      wrapper,
    });
    let value: Awaited<ReturnType<typeof result.current.mutateAsync>> | null =
      null;
    await act(async () => {
      value = await result.current.mutateAsync(PROFILE);
    });
    return value;
  }

  beforeEach(() => {
    setSession.mockResolvedValue({ data: {}, error: null });
  });

  it("기존 가입 본문을 카카오 가입으로 보내고 세션을 심는다", async () => {
    const bodies: unknown[] = [];
    const spy = vi.fn(async (request: Request) => {
      bodies.push(await request.clone().json());
      return json({
        session: { access_token: "at", refresh_token: "rt", expires_at: 1 },
        linkCode: "LINK01",
        tenantName: null,
      });
    });
    vi.stubGlobal("fetch", spy);

    expect(await complete()).toEqual({ kind: "done", linkCode: "LINK01" });
    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe("/api/auth/kakao/signup");
    expect(bodies[0]).toEqual({ kind: "profile", profile: PROFILE });
    expect(setSession).toHaveBeenCalledWith({
      access_token: "at",
      refresh_token: "rt",
    });
  });

  it("거절 문구는 기존 가입과 같은 모양으로 돌려준다", async () => {
    stubFetch(() => problem(400, "SIGNUP_PROFILE_REJECTED", "duplicate_phone"));
    expect(await complete()).toEqual({
      kind: "rejected",
      message: "duplicate_phone",
    });
  });

  it("임시 보관이 사라졌으면 카카오부터 다시 하라고 알린다", async () => {
    stubFetch(() => problem(401, "KAKAO_PENDING_MISSING", "x"));
    expect(await complete()).toEqual({ kind: "kakao", exit: "expired" });
  });

  it("그사이 가입이 끝났으면 로그인으로 보내라고 알린다", async () => {
    stubFetch(() => problem(409, "KAKAO_ALREADY_SIGNED_UP", "x"));
    expect(await complete()).toEqual({ kind: "kakao", exit: "signed_up" });
  });
});
