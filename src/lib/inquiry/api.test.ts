// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { getAuthHeaderMock, fetchMock } = vi.hoisted(() => ({
  getAuthHeaderMock: vi.fn(),
  fetchMock: vi.fn(),
}));

// ky 클라이언트(@/lib/http/client)는 세션의 토큰을 supabase 에서 읽는다.
vi.mock("../supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "u1" }, access_token: "tok" } },
      }),
    },
  },
}));

vi.mock("../apiFetch", async () => {
  const actual =
    await vi.importActual<typeof import("../apiFetch")>("../apiFetch");
  return { ...actual, getAuthHeader: getAuthHeaderMock };
});

import { TimeoutError } from "ky";
import {
  createPlanReport,
  evaluateReport,
  fetchReports,
  fetchSessionDetail,
  finalizeSession,
  postAssets,
  postSession,
  postSubmission,
  recommendTopics,
} from "./api";
import type { SubmissionSections } from "./types";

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

const bodies = new WeakMap<Request, string>();

beforeEach(() => {
  getAuthHeaderMock.mockResolvedValue({ Authorization: "Bearer tok" });
  stubBrowserRequest();
  // 요청 본문은 ky 가 읽고 나면 다시 읽을 수 없어서 호출 시점에 복사해 둔다.
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.set(request, await request.clone().text());
    return fetchMock(request);
  });
});

afterEach(() => {
  getAuthHeaderMock.mockReset();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function lastRequest() {
  const [request] = fetchMock.mock.calls.at(-1) as [Request];
  return request;
}
const lastBody = () => JSON.parse(bodies.get(lastRequest()) ?? "null");
const pathOf = (request: Request) => {
  const url = new URL(request.url);
  return url.pathname + url.search;
};

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
const problemResponse = (status: number, body: Record<string, unknown>) =>
  new Response(
    JSON.stringify({ type: "about:blank", title: "x", status, ...body }),
    { status, headers: { "content-type": "application/problem+json" } },
  );

const SID = "11111111-1111-4111-8111-111111111111";
const SECTIONS: SubmissionSections = {
  I: "a",
  II: "b",
  III: "c",
  IV: "d",
  V: "e",
  VI: "f",
  VII: "g",
  VIII: "h",
};

const SESSION_RESPONSE = {
  session: null,
  profile: null,
  quota: {
    quotaTotal: null,
    quotaUsed: null,
    quotaRemaining: null,
    planEndsAt: null,
    planLabel: null,
  },
  handoff: null,
  records: [],
  subjectCounts: [],
  assets: [],
  topics: [],
  gradeNote: null,
  replyResent: false,
};

describe("postSession", () => {
  test("resume 은 POST 본문 그대로 보내고 인증과 시간대 헤더를 싣는다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SESSION_RESPONSE));
    const result = await postSession({ action: "resume" });
    const request = lastRequest();
    expect(request.method).toBe("POST");
    expect(pathOf(request)).toBe("/api/inquiry/session");
    expect(request.headers.get("authorization")).toBe("Bearer tok");
    expect(request.headers.get("x-time-zone")).toBeTruthy();
    expect(lastBody()).toEqual({ action: "resume" });
    expect(result).toEqual({ kind: "ok", data: SESSION_RESPONSE });
  });

  test("취소 신호를 요청에 넘긴다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(SESSION_RESPONSE));
    const controller = new AbortController();
    await postSession({ action: "resume" }, controller.signal);
    expect(lastRequest().signal.aborted).toBe(false);
    controller.abort();
    fetchMock.mockClear();
    expect(
      (await postSession({ action: "resume" }, controller.signal)).kind,
    ).toBe("error");
  });

  test("세션이 없으면 요청 없이 401 UNAUTHENTICATED 오류다", async () => {
    getAuthHeaderMock.mockResolvedValue(null);
    expect(await postSession({ action: "resume" })).toMatchObject({
      kind: "error",
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("problem 오류는 code, detail, 확장 멤버를 extra 로 풀어 준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(429, {
        code: "QUOTA_EXHAUSTED",
        detail: "회차가 없어요.",
        tenantReason: "month_cap",
      }),
    );
    expect(
      await postSession({
        action: "create",
        info: {
          gradeLabel: "고2",
          semester: 1,
          career: "의사",
          area: "subject",
          subject: "생명",
          activityName: null,
        },
      }),
    ).toEqual({
      kind: "error",
      status: 429,
      code: "QUOTA_EXHAUSTED",
      message: "회차가 없어요.",
      extra: { tenantReason: "month_cap" },
    });
  });

  test("계약과 다른 성공 본문은 INVALID_RESPONSE 오류다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ session: "nope" }));
    expect(await postSession({ action: "resume" })).toMatchObject({
      kind: "error",
      status: 200,
      code: "INVALID_RESPONSE",
    });
  });

  test("네트워크 실패는 status 0 NETWORK 오류다(예외를 던지지 않는다)", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await postSession({ action: "resume" })).toMatchObject({
      kind: "error",
      status: 0,
      code: "NETWORK",
    });
  });

  test("타임아웃은 kind timeout 이다", async () => {
    fetchMock.mockImplementationOnce(async (request: Request) => {
      throw new TimeoutError(request);
    });
    expect(await postSession({ action: "resume" })).toEqual({
      kind: "timeout",
    });
  });
});

describe("postAssets, postSubmission", () => {
  test("postAssets 는 /assets 로 본문을 그대로 보내고 응답을 계약으로 읽는다", async () => {
    const data = { assets: [], warnings: [], planItemId: null };
    fetchMock.mockResolvedValue(jsonResponse(data));
    const body = { sessionId: SID, items: [], planItemId: null };
    expect(await postAssets(body)).toEqual({ kind: "ok", data });
    expect(pathOf(lastRequest())).toBe("/api/inquiry/assets");
    expect(lastBody()).toEqual(body);
  });

  test("postSubmission 은 /submission 으로 절 본문을 보낸다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}));
    await postSubmission({ sessionId: SID, sections: SECTIONS });
    expect(pathOf(lastRequest())).toBe("/api/inquiry/submission");
    expect(lastBody()).toEqual({ sessionId: SID, sections: SECTIONS });
  });
});

describe("조회", () => {
  test("fetchReports 는 쿼리 없이 GET 하고 목록 계약으로 읽는다", async () => {
    const data = {
      timeZone: "Asia/Seoul",
      items: [],
      open: null,
      archived: [],
    };
    fetchMock.mockResolvedValue(jsonResponse(data));
    expect(await fetchReports()).toEqual({ kind: "ok", data });
    const request = lastRequest();
    expect(request.method).toBe("GET");
    expect(pathOf(request)).toBe("/api/inquiry/reports");
  });

  test("fetchSessionDetail 은 sessionId 쿼리로 GET 한다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}));
    await fetchSessionDetail(SID);
    expect(pathOf(lastRequest())).toBe(`/api/inquiry/reports?sessionId=${SID}`);
  });
});

describe("생성 4개(P4 계약)", () => {
  test("recommendTopics, createPlanReport, evaluateReport 는 각자 경로로 본문을 보낸다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}));
    await recommendTopics({ sessionId: SID, seedTopic: null });
    expect(pathOf(lastRequest())).toBe("/api/inquiry/recommend-topics");
    expect(lastBody()).toEqual({ sessionId: SID, seedTopic: null });
    await createPlanReport({ sessionId: SID, topicId: "t1" });
    expect(pathOf(lastRequest())).toBe("/api/inquiry/plan-report");
    await evaluateReport({ sessionId: SID });
    expect(pathOf(lastRequest())).toBe("/api/inquiry/evaluate-report");
  });

  test("생성 실패 problem 의 확장 멤버(attempts, issues, terminal)가 보존된다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(502, {
        code: "MODEL_UPSTREAM_FAILED",
        detail: "다시 시도해 주세요.",
        attempts: 3,
        issues: [{ code: "X", message: "m" }],
        terminal: false,
      }),
    );
    expect(
      await createPlanReport({ sessionId: SID, topicId: "t1" }),
    ).toMatchObject({
      kind: "error",
      status: 502,
      code: "MODEL_UPSTREAM_FAILED",
      extra: { attempts: 3, terminal: false },
    });
  });

  test("생성 타임아웃은 kind timeout 이다", async () => {
    fetchMock.mockImplementationOnce(async (request: Request) => {
      throw new TimeoutError(request);
    });
    expect(await evaluateReport({ sessionId: SID })).toEqual({
      kind: "timeout",
    });
  });

  test("finalizeSession 은 /finalize 를 부르고 확정 응답을 계약으로 읽는다", async () => {
    const data = {
      status: "completed",
      activityRecordId: "ar1",
      finalReportId: "fr1",
      replySent: null,
    };
    fetchMock.mockResolvedValue(jsonResponse(data));
    const fields = {
      topic: "t",
      concept: "c",
      method: "m",
      result: "r",
      limitation: "l",
      numbers: [],
      sources: [],
    };
    expect(await finalizeSession({ sessionId: SID, fields })).toEqual({
      kind: "ok",
      data,
    });
    expect(pathOf(lastRequest())).toBe("/api/inquiry/finalize");
    expect(lastBody()).toEqual({ sessionId: SID, fields });
  });
});
