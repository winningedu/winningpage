// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestDesignReport } from "@/lib/performance/designReport";
import {
  finalizeSubmission,
  requestEvaluation,
} from "@/lib/performance/evaluation";
import {
  analyzeGuideUpload,
  submitManualGuide,
  uploadGuidePhotos,
} from "@/lib/performance/guideUpload";
import {
  fetchSavedReportDetail,
  fetchSavedReportsList,
} from "@/lib/performance/reports";
import { fetchSessionDetail } from "@/lib/performance/session";
import {
  fetchSubmissionForm,
  saveSubmission,
} from "@/lib/performance/submission";
import { recommendTopics } from "@/lib/performance/topics";

// 수행평가 호출은 토큰을 인자로 받지 않는다. 공용 ky 클라이언트가 세션의 토큰을 붙이고, 세션이 없으면 헤더를 생략한다.
const session = vi.hoisted(() => ({
  current: null as null | { user: { id: string }; access_token: string },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: session.current } }) },
  },
}));

const fetchMock = vi.hoisted(() => vi.fn());

beforeEach(() => {
  session.current = null;
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          type: "about:blank",
          title: "Error",
          status: 500,
          code: "INTERNAL_ERROR",
          detail: "x",
        }),
        {
          status: 500,
          headers: { "content-type": "application/problem+json" },
        },
      ),
  );
  // Node 의 Request 는 상대 URL 을 해석하지 못해서 브라우저처럼 문서 주소 기준으로 풀어 준다.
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
  vi.stubGlobal("fetch", (request: Request) => fetchMock(request));
});
afterEach(() => vi.unstubAllGlobals());

const SESSION_ID = "3f2a9c1e-5b7d-4e8a-9c3b-1a2b3c4d5e6f";

const calls = {
  fetchSessionDetail: () => fetchSessionDetail({ sessionId: SESSION_ID }),
  fetchSavedReportsList: () => fetchSavedReportsList({}),
  fetchSavedReportDetail: () =>
    fetchSavedReportDetail({ sessionId: SESSION_ID }),
  fetchSubmissionForm: () => fetchSubmissionForm({ sessionId: SESSION_ID }),
  saveSubmission: () =>
    saveSubmission({ sessionId: SESSION_ID, fields: {}, mode: "draft" }),
  recommendTopics: () => recommendTopics({ sessionId: SESSION_ID }),
  requestDesignReport: () =>
    requestDesignReport({ sessionId: SESSION_ID, topicId: "p" }),
  requestEvaluation: () =>
    requestEvaluation({ sessionId: SESSION_ID, submissionId: "x" }),
  finalizeSubmission: () =>
    finalizeSubmission({
      sessionId: SESSION_ID,
      submissionId: "x",
      action: "confirm",
    }),
  analyzeGuideUpload: () =>
    analyzeGuideUpload({ sessionId: SESSION_ID, attachmentIds: ["a"] }),
  submitManualGuide: () =>
    submitManualGuide({ sessionId: SESSION_ID, freetext: "t" }),
  uploadGuidePhotos: () =>
    uploadGuidePhotos({
      sessionId: SESSION_ID,
      files: [new File(["x"], "a.png", { type: "image/png" })],
    }),
};

describe.each(Object.entries(calls))("%s 인증 헤더", (_name, call) => {
  it("세션이 없으면 Authorization 헤더를 보내지 않는다", async () => {
    await call().catch(() => undefined);
    expect(fetchMock).toHaveBeenCalled();
    const [request] = fetchMock.mock.calls[0] as [Request];
    expect(request.headers.has("authorization")).toBe(false);
  });

  it("세션이 있으면 그 세션의 토큰을 보낸다", async () => {
    session.current = { user: { id: "u1" }, access_token: "tok" };
    await call().catch(() => undefined);
    const [request] = fetchMock.mock.calls[0] as [Request];
    expect(request.headers.get("authorization")).toBe("Bearer tok");
  });
});
