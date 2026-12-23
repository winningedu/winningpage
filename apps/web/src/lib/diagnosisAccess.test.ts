// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gateState = vi.hoisted(() => ({ on: false }));

vi.mock("@/config/site", async (orig) => {
  const actual = await orig<typeof import("@/config/site")>();
  return {
    ...actual,
    site: {
      ...actual.site,
      features: {
        ...actual.site.features,
        get tenantServiceGate() {
          return gateState.on;
        },
      },
    },
  };
});

// ky 클라이언트(@/lib/http/client)는 세션의 토큰을 supabase 에서 읽는다.
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

import {
  checkDiagnosisAccess,
  consumeDiagnosisAttempt,
} from "@/lib/diagnosisAccess";

const fetchMock = vi.fn();
const bodies = new WeakMap<Request, string>();

// Node 의 Request 는 상대 URL 을 해석하지 못해서 브라우저처럼 문서 주소 기준으로 풀어 준다.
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

beforeEach(() => {
  gateState.on = false;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  stubBrowserRequest();
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.set(request, await request.clone().text());
    return fetchMock(request);
  });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function lastRequest() {
  const [request] = fetchMock.mock.calls.at(-1) as [Request];
  return request;
}

const ok = (body: unknown) =>
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );

const problem = (
  status: number,
  code: string,
  detail: string,
  extra: Record<string, unknown> = {},
) =>
  fetchMock.mockResolvedValue(
    new Response(
      JSON.stringify({
        type: "about:blank",
        title: "x",
        status,
        detail,
        code,
        ...extra,
      }),
      { status, headers: { "content-type": "application/problem+json" } },
    ),
  );

const ACCESS = {
  allowed: false,
  freeAvailable: false,
  quotaRemaining: null,
  quotaTotal: null,
  planEndsAt: null,
};

describe("checkDiagnosisAccess", () => {
  it("POST /api/diagnosis/access 응답을 그대로 싣는다", async () => {
    ok({ ...ACCESS, allowed: true, freeAvailable: true, quotaRemaining: 2 });
    const result = await checkDiagnosisAccess();
    expect(new URL(lastRequest().url).pathname).toBe("/api/diagnosis/access");
    expect(lastRequest().method).toBe("POST");
    expect(result).toEqual({
      allowed: true,
      freeAvailable: true,
      quotaRemaining: 2,
      quotaTotal: null,
      planEndsAt: null,
      tenantReason: null,
      checkFailed: false,
    });
  });

  it("스쿨멘토 응답의 tenantReason 을 싣는다", async () => {
    ok({ ...ACCESS, tenantReason: "catch_all" });
    const result = await checkDiagnosisAccess();
    expect(result.allowed).toBe(false);
    expect(result.tenantReason).toBe("catch_all");
  });

  it("위닝 응답은 tenantReason 이 null 이다", async () => {
    ok(ACCESS);
    expect((await checkDiagnosisAccess()).tenantReason).toBeNull();
  });
});

describe("consumeDiagnosisAttempt", () => {
  it("attemptId 를 보내고 성공 status 로 진행한다", async () => {
    ok({
      status: "charged",
      charged: true,
      quotaRemaining: 1,
      quotaTotal: 3,
      planEndsAt: null,
    });
    expect(await consumeDiagnosisAttempt("a1")).toEqual({
      outcome: "proceed",
      status: "charged",
    });
    expect(new URL(lastRequest().url).pathname).toBe("/api/diagnosis/consume");
    expect(JSON.parse(bodies.get(lastRequest()) ?? "null")).toEqual({
      attemptId: "a1",
    });
  });

  it("같은 attemptId 를 Idempotency-Key 로 보낸다", async () => {
    ok({
      status: "charged",
      charged: true,
      quotaRemaining: 1,
      quotaTotal: 3,
      planEndsAt: null,
    });
    await consumeDiagnosisAttempt("a1");
    expect(lastRequest().headers.get("Idempotency-Key")).toBe("a1");
  });

  it("거부 problem 의 tenantReason 을 blocked 에 싣는다", async () => {
    problem(409, "QUOTA_EXHAUSTED", "이용 가능한 횟수를 모두 사용했어요.", {
      tenantReason: "month_cap",
    });
    expect(await consumeDiagnosisAttempt("a1")).toMatchObject({
      outcome: "blocked",
      code: "QUOTA_EXHAUSTED",
      message: "이용 가능한 횟수를 모두 사용했어요.",
      tenantReason: "month_cap",
    });
  });

  it.each(["NO_ENTITLEMENT", "ENTITLEMENT_EXPIRED", "ATTEMPT_CONFLICT"])(
    "%s 도 막는다",
    async (code) => {
      problem(403, code, "x");
      expect(await consumeDiagnosisAttempt("a1")).toMatchObject({
        outcome: "blocked",
        code,
        tenantReason: null,
      });
    },
  );
});

describe("서버가 명시적으로 거부하지 않은 실패는 관대하다", () => {
  it("진입 확인이 5xx 면 위닝은 연다", async () => {
    problem(500, "INTERNAL_ERROR", "x");
    expect(await checkDiagnosisAccess()).toMatchObject({
      allowed: true,
      checkFailed: false,
    });
  });

  it("진입 확인에 응답이 없어도 위닝은 연다", async () => {
    fetchMock.mockRejectedValue(new TypeError("network"));
    expect(await checkDiagnosisAccess()).toMatchObject({
      allowed: true,
      checkFailed: false,
    });
  });

  it("진입 확인이 401 이면 위닝은 연다", async () => {
    problem(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
    expect(await checkDiagnosisAccess()).toMatchObject({ allowed: true });
  });

  it("계약과 어긋난 200 도 위닝은 연다", async () => {
    ok({ allowed: "yes" });
    expect(await checkDiagnosisAccess()).toMatchObject({ allowed: true });
  });

  it("제출 소진이 5xx 나 INVALID_ATTEMPT_ID 면 위닝은 흘려보낸다", async () => {
    problem(500, "INTERNAL_ERROR", "x");
    expect(await consumeDiagnosisAttempt("a1")).toEqual({
      outcome: "fail-open",
    });
    problem(400, "INVALID_ATTEMPT_ID", "x");
    expect(await consumeDiagnosisAttempt("a1")).toEqual({
      outcome: "fail-open",
    });
  });
});

describe("스쿨멘토는 판정 실패를 열어 주지 않는다", () => {
  beforeEach(() => {
    gateState.on = true;
  });

  it("진입 확인이 5xx 면 checkFailed 로 막는다", async () => {
    problem(500, "INTERNAL_ERROR", "x");
    expect(await checkDiagnosisAccess()).toMatchObject({
      allowed: false,
      checkFailed: true,
    });
  });

  it("진입 확인 호출이 던져도 checkFailed 로 막는다", async () => {
    fetchMock.mockRejectedValue(new TypeError("network"));
    expect(await checkDiagnosisAccess()).toMatchObject({
      allowed: false,
      checkFailed: true,
    });
  });

  it("제출 소진이 5xx 면 check-failed 로 막는다", async () => {
    problem(500, "INTERNAL_ERROR", "x");
    expect(await consumeDiagnosisAttempt("a1")).toEqual({
      outcome: "check-failed",
    });
  });
});
