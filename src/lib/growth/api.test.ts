// @vitest-environment jsdom
// 성장설계 API 클라이언트. 진짜 ky 와 계약 스키마(shared/growth)를 쓰고 fetch 만 가짜로 바꾼다.
import { TimeoutError } from "ky";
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

import {
  collectCommit,
  collectExtract,
  collectSummary,
  collectUploadUrl,
  fetchChildReportDetail,
  fetchChildReports,
  fetchPlan,
  fetchReportDetail,
  fetchReports,
  fetchSurveyBootstrap,
  patchPlanItem,
  runReportStep,
  saveSurvey,
} from "./api";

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
function lastBody() {
  return JSON.parse(bodies.get(lastRequest()) ?? "null");
}
function lastUrl() {
  const url = new URL(lastRequest().url);
  return `${url.pathname}${url.search}`;
}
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

const RID = "11111111-1111-4111-8111-111111111111";
const CID = "22222222-2222-4222-8222-222222222222";

const ENTITLEMENT = {
  hasAccess: true,
  quotaTotal: null,
  quotaRemaining: null,
  planEndsAt: null,
  planLabel: null,
};
const BOOTSTRAP = {
  questions: [],
  entitlement: ENTITLEMENT,
  profile: null,
  profileInitial: null,
  openReport: null,
  activityOverview: {
    total: 0,
    bySource: {
      performance: 0,
      self: 0,
      deep: 0,
      manual: 0,
      upload: 0,
      total: 0,
    },
    byGroup: { curricular: 0, extracurricular: 0, unclassified: 0 },
    firstYear: { count: 0, level: "none", label: "없음" },
  },
  reports: [],
  archivedCount: 0,
  prefill: {
    survey: null,
    autoFilled: { favoriteSubjects: [], books: [] },
    previousAnswers: null,
  },
  promotion: null,
};
const SUMMARY = {
  range: { semesters: ["고2-1"], description: "고2 1학기" },
  omitted: { ids: [], reasons: [] },
  bySource: {
    performance: 0,
    self: 0,
    deep: 0,
    manual: 0,
    upload: 0,
    total: 0,
  },
  byGroup: { curricular: 0, extracurricular: 0, unclassified: 0 },
  semesters: [],
  firstYear: { count: 0, level: "none", label: "없음" },
  uploadsPending: 0,
  uploads: [],
  uploadQuotaBySemester: {},
  analysisActivityIds: [],
  gradeInputs: { system: null, semesters: [], note: null },
  monthlyPlan: false,
  warnings: [],
};
const LIST = {
  timeZone: "Asia/Seoul",
  items: [],
  open: null,
  archivedCount: 0,
  lastTerminal: null,
};

describe("fetchSurveyBootstrap", () => {
  test("인증과 시간대 헤더를 실어 GET 하고 성공 본문을 ok 로 돌려준다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(BOOTSTRAP));
    const result = await fetchSurveyBootstrap();
    const request = lastRequest();
    expect(request.method).toBe("GET");
    expect(lastUrl()).toBe("/api/growth/survey");
    expect(request.headers.get("authorization")).toBe("Bearer tok");
    expect(request.headers.get("x-time-zone")).toBeTruthy();
    expect(result).toEqual({ kind: "ok", data: BOOTSTRAP });
  });

  test("react-query 의 signal 을 요청에 싣는다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(BOOTSTRAP));
    const controller = new AbortController();
    await fetchSurveyBootstrap(controller.signal);
    controller.abort();
    expect(lastRequest().signal.aborted).toBe(true);
  });

  test("세션이 없으면 요청 없이 401 UNAUTHENTICATED 오류다", async () => {
    getAuthHeaderMock.mockResolvedValue(null);
    expect(await fetchSurveyBootstrap()).toMatchObject({
      kind: "error",
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("problem 본문은 code, message(detail), extra(확장 멤버)로 풀어 준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(409, {
        detail: "닫힌 회차",
        code: "REPORT_NOT_OPEN",
        open: { id: "r1" },
      }),
    );
    expect(await fetchSurveyBootstrap()).toEqual({
      kind: "error",
      status: 409,
      code: "REPORT_NOT_OPEN",
      message: "닫힌 회차",
      extra: { open: { id: "r1" } },
    });
  });

  test("타임아웃은 timeout, 네트워크 실패는 status 0 NETWORK 로 돌려준다", async () => {
    fetchMock.mockImplementationOnce(async (request: Request) => {
      throw new TimeoutError(request);
    });
    expect(await fetchSurveyBootstrap()).toEqual({ kind: "timeout" });
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await fetchSurveyBootstrap()).toMatchObject({
      kind: "error",
      status: 0,
      code: "NETWORK",
    });
  });

  test("계약과 다른 성공 본문은 INVALID_RESPONSE 오류다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ questions: "x" }));
    expect(await fetchSurveyBootstrap()).toMatchObject({
      kind: "error",
      status: 200,
      code: "INVALID_RESPONSE",
    });
  });
});

describe("saveSurvey", () => {
  const saved = { reportId: RID, answered: 1, total: 24, savedAt: "t" };

  test("reportId 와 answers 를 JSON 으로 POST 한다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(saved));
    const result = await saveSurvey({
      reportId: RID,
      answers: { q1: "답", q2: null },
    });
    expect(lastRequest().method).toBe("POST");
    expect(lastUrl()).toBe("/api/growth/survey");
    expect(lastBody()).toEqual({
      reportId: RID,
      answers: { q1: "답", q2: null },
    });
    expect(result).toEqual({ kind: "ok", data: saved });
  });

  test("reportId 가 없으면 바디에서도 뺀다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(saved));
    await saveSurvey({ answers: { q1: "답" } });
    expect(lastBody()).toEqual({ answers: { q1: "답" } });
  });
});

describe("collect", () => {
  test("collectSummary 는 action summary 로 POST 한다", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ reportId: RID, summary: SUMMARY, activities: [] }),
    );
    const result = await collectSummary({ track: "고2" });
    expect(lastUrl()).toBe("/api/growth/collect");
    expect(lastBody()).toEqual({ action: "summary", track: "고2" });
    expect(result.kind).toBe("ok");
  });

  test("collectCommit 은 action commit 으로 POST 한다", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ reportId: RID, summary: SUMMARY, committed: true }),
    );
    await collectCommit({ track: "고3", current: { grade: 3, semester: 1 } });
    expect(lastBody()).toEqual({
      action: "commit",
      track: "고3",
      current: { grade: 3, semester: 1 },
    });
  });

  test("collectUploadUrl 은 upload 메타를 평평하게 action upload-url 로 보낸다", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        uploadId: "up1",
        bucket: "b",
        path: "p",
        token: "t",
        signedUrl: "https://signed",
      }),
    );
    const upload = {
      fileName: "a.pdf",
      mimeType: "application/pdf",
      byteSize: 10,
      gradeLabel: "고1" as const,
      semester: 1 as const,
      consent: true as const,
    };
    const result = await collectUploadUrl(upload);
    expect(lastBody()).toEqual({ action: "upload-url", ...upload });
    expect(result.kind).toBe("ok");
  });

  test("collectExtract 는 추출 실패(status failed)도 ok 로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ uploadId: "up1", status: "failed", error: "읽지 못함" }),
    );
    const result = await collectExtract("up1");
    expect(lastBody()).toEqual({ action: "extract", uploadId: "up1" });
    expect(result).toEqual({
      kind: "ok",
      data: { uploadId: "up1", status: "failed", error: "읽지 못함" },
    });
  });

  test("업로드 형식 오류는 problem 의 code 로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(415, {
        detail: "지원하지 않는 형식",
        code: "UNSUPPORTED_MIME",
      }),
    );
    expect(
      await collectUploadUrl({
        fileName: "a.mp4",
        mimeType: "video/mp4",
        byteSize: 1,
        gradeLabel: "고1",
        semester: 1,
        consent: true,
      }),
    ).toMatchObject({ kind: "error", status: 415, code: "UNSUPPORTED_MIME" });
  });
});

describe("runReportStep", () => {
  test("reportId 와 step 을 POST 하고 성공 본문을 돌려준다", async () => {
    const body = {
      reportId: RID,
      step: 3,
      result: "ok",
      attempts: 1,
      nextStep: 4,
      progress: [],
    };
    fetchMock.mockResolvedValue(jsonResponse(body));
    const result = await runReportStep({ reportId: RID, step: 3 });
    expect(lastUrl()).toBe("/api/growth/report");
    expect(lastBody()).toEqual({ reportId: RID, step: 3 });
    expect(result).toEqual({ kind: "ok", data: body });
  });

  test("모델 실패 problem 은 attempts, issues, terminal 을 extra 로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(422, {
        detail: "기준 미달",
        code: "STEP_VALIDATION_FAILED",
        attempts: 3,
        issues: [],
        terminal: true,
      }),
    );
    expect(await runReportStep({ reportId: RID, step: 2 })).toEqual({
      kind: "error",
      status: 422,
      code: "STEP_VALIDATION_FAILED",
      message: "기준 미달",
      extra: { attempts: 3, issues: [], terminal: true },
    });
  });
});

describe("저장 리포트와 학부모 열람", () => {
  test("fetchReports 는 GET 으로 목록을 읽는다", async () => {
    fetchMock.mockResolvedValue(jsonResponse(LIST));
    expect(await fetchReports()).toEqual({ kind: "ok", data: LIST });
    expect(lastUrl()).toBe("/api/growth/reports");
  });

  test("fetchReportDetail 은 reportId 와 view 를 쿼리로 붙인다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ report: {} }));
    await fetchReportDetail(RID, "parent");
    expect(lastUrl()).toBe(`/api/growth/reports?reportId=${RID}&view=parent`);
  });

  test("fetchChildReports 는 childId 쿼리로 GET 한다", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ ...LIST, child: { id: CID, name: null } }),
    );
    const result = await fetchChildReports(CID);
    expect(result.kind).toBe("ok");
    expect(lastUrl()).toBe(`/api/growth/reports?childId=${CID}`);
  });

  test("fetchChildReportDetail 은 reportId, childId, view=parent 를 붙인다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ report: {} }));
    await fetchChildReportDetail(CID, RID);
    expect(lastUrl()).toBe(
      `/api/growth/reports?reportId=${RID}&childId=${CID}&view=parent`,
    );
  });

  test("403 NOT_LINKED 는 오류로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(403, {
        detail: "연결된 자녀가 아니에요.",
        code: "NOT_LINKED",
      }),
    );
    expect(await fetchChildReports(CID)).toMatchObject({
      kind: "error",
      status: 403,
      code: "NOT_LINKED",
    });
  });
});

describe("실행계획", () => {
  test("fetchPlan 은 reportId 가 있을 때만 쿼리로 붙인다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ plan: {} }));
    await fetchPlan();
    expect(lastUrl()).toBe("/api/growth/plan");
    await fetchPlan(RID);
    expect(lastUrl()).toBe(`/api/growth/plan?reportId=${RID}`);
  });

  test("patchPlanItem 은 액션을 PATCH 바디로 보낸다", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ changed: true }));
    await patchPlanItem({ action: "check", itemId: RID, done: true });
    expect(lastRequest().method).toBe("PATCH");
    expect(lastUrl()).toBe("/api/growth/plan/item");
    expect(lastBody()).toEqual({ action: "check", itemId: RID, done: true });
  });

  test("409 REPORT_NOT_LATEST 는 오류로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(409, { detail: "최신만", code: "REPORT_NOT_LATEST" }),
    );
    expect(
      await patchPlanItem({ action: "check", itemId: RID, done: false }),
    ).toMatchObject({ kind: "error", status: 409, code: "REPORT_NOT_LATEST" });
  });
});
