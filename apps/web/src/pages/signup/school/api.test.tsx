// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { SchoolSignupBody } from "@winning/shared/signup/school-student.js";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useLookupTenant,
  useSubmitKakaoSchoolSignup,
  useSubmitSchoolSignup,
} from "@/pages/signup/school/api";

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

function problem(status: number, code: string, extra: object = {}) {
  return new Response(
    JSON.stringify({
      type: "about:blank",
      title: "x",
      status,
      detail: "문구",
      code,
      ...extra,
    }),
    { status, headers: { "content-type": "application/problem+json" } },
  );
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function stubFetch(respond: (request: Request) => Promise<Response>) {
  const bodies: unknown[] = [];
  const spy = vi.fn(async (request: Request) => {
    bodies.push(JSON.parse((await request.clone().text()) || "null"));
    return respond(request);
  });
  vi.stubGlobal("fetch", spy);
  return Object.assign(spy, { bodies });
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
);

beforeEach(() => {
  getSession.mockResolvedValue({ data: { session: null } });
  stubBrowserRequest();
});

afterEach(() => {
  vi.unstubAllGlobals();
  getSession.mockReset();
  setSession.mockReset();
});

describe("useLookupTenant", () => {
  async function lookup(code: string) {
    const { result } = renderHook(() => useLookupTenant(), { wrapper });
    let value: Awaited<ReturnType<typeof result.current.mutateAsync>> | null =
      null;
    await act(async () => {
      value = await result.current.mutateAsync(code);
    });
    return value;
  }

  it("코드를 POST로 보내고 소속을 돌려받는다", async () => {
    const spy = stubFetch(async () =>
      json({ tenantId: "t-1", name: "새빛중학교", orgType: "학교" }),
    );

    const result = await lookup("ABCDEFGH");

    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe(
      "/api/signup/tenant-lookup",
    );
    expect(request?.method).toBe("POST");
    expect(spy.bodies[0]).toEqual({ code: "ABCDEFGH" });
    expect(result).toEqual({
      ok: true,
      tenant: { id: "t-1", name: "새빛중학교", orgType: "학교" },
    });
  });

  it("없는 코드(404)는 not_found, 시도 초과(429)는 too_many로 구분한다", async () => {
    stubFetch(async () => problem(404, "TENANT_NOT_FOUND"));
    expect(await lookup("ABCDEFGH")).toEqual({
      ok: false,
      reason: "not_found",
    });

    stubFetch(async () => problem(429, "WC068"));
    expect(await lookup("ABCDEFGH")).toEqual({
      ok: false,
      reason: "too_many",
    });
  });

  it("네트워크 실패와 계약에 맞지 않는 응답은 unknown이다", async () => {
    stubFetch(async () => {
      throw new TypeError("offline");
    });
    expect(await lookup("ABCDEFGH")).toEqual({ ok: false, reason: "unknown" });

    stubFetch(async () => json({ tenantId: 1 }));
    expect(await lookup("ABCDEFGH")).toEqual({ ok: false, reason: "unknown" });
  });
});

const BODY: SchoolSignupBody = {
  name: "김학생",
  phone: "01012345678",
  birthDate: "2010-03-04",
  gender: "남",
  tenantCode: "ABCDEFGH",
  grade: "중2",
  className: "3",
  number: 7,
  guardianConsent: false,
  agreeService: true,
  agreePrivacy: true,
  agreeMarketing: false,
  agreePrivacyAdditional: false,
};

describe("useSubmitSchoolSignup", () => {
  async function submit() {
    const { result } = renderHook(() => useSubmitSchoolSignup(), { wrapper });
    let value: Awaited<ReturnType<typeof result.current.mutateAsync>> | null =
      null;
    await act(async () => {
      value = await result.current.mutateAsync(BODY);
    });
    return value;
  }

  it("본문을 POST로 보내고 연결코드를 돌려받는다", async () => {
    getSession.mockResolvedValue({
      data: { session: { user: { id: "u1" }, access_token: "access" } },
    });
    const spy = stubFetch(async () =>
      json({ linkCode: "LINK12", tenantName: "새빛중학교" }),
    );

    const result = await submit();

    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe(
      "/api/signup/school-student",
    );
    expect(request?.headers.get("authorization")).toBe("Bearer access");
    expect(spy.bodies[0]).toEqual(BODY);
    expect(result).toEqual({
      ok: true,
      linkCode: "LINK12",
      tenantName: "새빛중학교",
    });
  });

  it("서버 오류 코드와 칸을 그대로 돌려준다", async () => {
    stubFetch(async () =>
      problem(409, "NUMBER_TAKEN_SAME_NAME", { field: "number" }),
    );
    expect(await submit()).toEqual({
      ok: false,
      code: "NUMBER_TAKEN_SAME_NAME",
      field: "number",
    });
  });

  it("본문 검증 실패(VALIDATION_FAILED)는 첫 오류의 칸을 VALIDATION 의 field 로 바꾼다", async () => {
    stubFetch(async () =>
      problem(400, "VALIDATION_FAILED", {
        errors: [
          { path: "birthDate", message: "입력한 내용을 확인해 주세요." },
        ],
      }),
    );
    expect(await submit()).toEqual({
      ok: false,
      code: "VALIDATION",
      field: "birthDate",
    });
  });

  it("응답이 없거나 problem 이 아니면 UNKNOWN 이다", async () => {
    stubFetch(async () => {
      throw new TypeError("offline");
    });
    expect(await submit()).toEqual({ ok: false, code: "UNKNOWN" });

    stubFetch(async () => new Response("", { status: 500 }));
    expect(await submit()).toEqual({ ok: false, code: "UNKNOWN" });
  });
});

const KAKAO_SESSION = {
  access_token: "kakao-access",
  refresh_token: "kakao-refresh",
  expires_at: 1,
};

describe("useSubmitKakaoSchoolSignup", () => {
  async function submit() {
    const { result } = renderHook(() => useSubmitKakaoSchoolSignup(), {
      wrapper,
    });
    let value: Awaited<ReturnType<typeof result.current.mutateAsync>> | null =
      null;
    await act(async () => {
      value = await result.current.mutateAsync(BODY);
    });
    return value;
  }

  it("학생 본문을 카카오 가입으로 보내고 세션을 심은 뒤 연결코드를 돌려받는다", async () => {
    setSession.mockResolvedValue({ error: null });
    const spy = stubFetch(async () =>
      json({
        session: KAKAO_SESSION,
        linkCode: "LINK12",
        tenantName: "새빛중학교",
      }),
    );

    const result = await submit();

    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe("/api/auth/kakao/signup");
    expect(request?.method).toBe("POST");
    expect(spy.bodies[0]).toEqual({ kind: "school-student", student: BODY });
    expect(setSession).toHaveBeenCalledWith({
      access_token: "kakao-access",
      refresh_token: "kakao-refresh",
    });
    expect(result).toEqual({
      ok: true,
      linkCode: "LINK12",
      tenantName: "새빛중학교",
    });
  });

  it("학교 가입 거절 코드와 칸은 이메일 가입과 같게 돌려준다", async () => {
    stubFetch(async () =>
      problem(409, "NUMBER_TAKEN_SAME_NAME", { field: "number" }),
    );
    expect(await submit()).toEqual({
      ok: false,
      code: "NUMBER_TAKEN_SAME_NAME",
      field: "number",
    });

    stubFetch(async () =>
      problem(400, "VALIDATION_FAILED", {
        errors: [
          { path: "birthDate", message: "입력한 내용을 확인해 주세요." },
        ],
      }),
    );
    expect(await submit()).toEqual({
      ok: false,
      code: "VALIDATION",
      field: "birthDate",
    });
  });

  it("응답이 없거나 problem 이 아니면 UNKNOWN 이다", async () => {
    stubFetch(async () => {
      throw new TypeError("offline");
    });
    expect(await submit()).toEqual({ ok: false, code: "UNKNOWN" });
  });

  it("임시 보관 없음과 다른 모드는 expired, 이미 가입은 signed_up 으로 돌려준다", async () => {
    stubFetch(async () => problem(401, "KAKAO_PENDING_MISSING"));
    expect(await submit()).toEqual({ ok: false, exit: "expired" });

    stubFetch(async () => problem(409, "KAKAO_PENDING_MODE_MISMATCH"));
    expect(await submit()).toEqual({ ok: false, exit: "expired" });

    stubFetch(async () => problem(409, "KAKAO_ALREADY_SIGNED_UP"));
    expect(await submit()).toEqual({ ok: false, exit: "signed_up" });
  });
});
