// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// ky 클라이언트(@/lib/http/client)는 세션의 토큰을 supabase 에서 읽는다.
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

const mockUniversities = vi.fn();
const mockDepartments = vi.fn();
vi.mock("@/lib/diagnosisAdmissionMasterQueries", () => ({
  fetchAdmissionUniversities: () => mockUniversities(),
  fetchAdmissionDepartments: (key: string) => mockDepartments(key),
}));

import { scoreDiagnosisV3 } from "@winning/core/diagnosis-v3/index.js";
import {
  CALC_EXAMPLE_CONTEXT,
  validAnswers,
} from "@winning/core/diagnosis-v3/testFixtures.js";
import { NO_SUBJECT_REFLECTION_LABEL } from "@/lib/diagnosisAdmissionCascade";
import {
  resolveAdmissionTarget,
  submitDiagnosisV3,
} from "@/lib/diagnosisSubmitApi";

const ATTEMPT_ID = "98af95da-47bf-4cee-8a2e-7d70d07fb1c9";
const ANSWERS = { q1: 3 };

// A real engine document read back from jsonb, as the server returns it.
const DOCUMENT = JSON.parse(
  JSON.stringify(scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT)),
);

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
  stubBrowserRequest();
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.set(request, await request.clone().text());
    return fetchMock(request);
  });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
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

const submit = () =>
  submitDiagnosisV3({ attemptId: ATTEMPT_ID, answers: ANSWERS });

describe("submitDiagnosisV3", () => {
  test("attemptId와 answers를 /api/diagnosis/submit 에 POST 하고 결과를 돌려준다", async () => {
    ok({ schemaVersion: "2026-11-v3", payload: DOCUMENT });
    expect(await submit()).toEqual({
      ok: true,
      schemaVersion: "2026-11-v3",
      payload: DOCUMENT,
    });
    expect(new URL(lastRequest().url).pathname).toBe("/api/diagnosis/submit");
    expect(lastRequest().method).toBe("POST");
    expect(JSON.parse(bodies.get(lastRequest()) ?? "null")).toEqual({
      attemptId: ATTEMPT_ID,
      answers: ANSWERS,
    });
  });

  test("서버 거절은 코드와 함께 rejected 다", async () => {
    problem(400, "INVALID_ANSWERS", "답안이 올바르지 않습니다.");
    expect(await submit()).toMatchObject({
      ok: false,
      reason: "rejected",
      code: "INVALID_ANSWERS",
    });
  });

  test("401 은 세션 만료라 no-session 이다", async () => {
    problem(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
    expect(await submit()).toEqual({ ok: false, reason: "no-session" });
  });

  test("거절 결과는 상태 코드, 서버 메시지, 문항 오류 목록을 함께 준다", async () => {
    problem(400, "INVALID_ANSWERS", "답안이 올바르지 않습니다.", {
      errors: [{ path: "q13", message: "invalid" }],
    });
    expect(await submit()).toEqual({
      ok: false,
      reason: "rejected",
      status: 400,
      code: "INVALID_ANSWERS",
      message: "답안이 올바르지 않습니다.",
      errors: [{ question: "q13", reason: "invalid" }],
    });
  });

  test("모르는 문항 id 의 오류 목록은 싣지 않는다", async () => {
    problem(400, "INVALID_ANSWERS", "x", {
      errors: [{ path: "nope", message: "invalid" }],
    });
    expect(await submit()).not.toHaveProperty("errors");
  });

  test("problem 이 아닌 4xx 는 코드와 메시지가 null 이다", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 413 }));
    expect(await submit()).toEqual({
      ok: false,
      reason: "rejected",
      status: 413,
      code: null,
      message: null,
    });
  });

  test("fetch 자체가 실패하면 network 다", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    expect(await submit()).toEqual({ ok: false, reason: "network" });
  });

  test("계약과 어긋난 200 은 network 처럼 다시 시도하게 한다", async () => {
    ok({ schemaVersion: 3 });
    expect(await submit()).toEqual({ ok: false, reason: "network" });
  });

  test("리포트 문서 모양이 아닌 payload 는 network 처럼 다시 시도하게 한다", async () => {
    ok({ schemaVersion: "2026-11-v3", payload: { pages: [] } });
    expect(await submit()).toEqual({ ok: false, reason: "network" });
  });
});

describe("resolveAdmissionTarget", () => {
  const CASCADE = {
    university: "연세대",
    department: "경영학과",
    admissionType: "교과",
    detailType: "추천형",
  };

  beforeEach(() => {
    mockUniversities.mockResolvedValue({
      data: [{ university_key: "yonsei", university_name: "연세대" }],
      error: null,
    });
    mockDepartments.mockResolvedValue({
      data: [{ department_key: "biz", department_name: "경영학과" }],
      error: null,
    });
  });

  test("16번 선택 이름을 입결 자연키로 바꾼다", async () => {
    expect(await resolveAdmissionTarget(CASCADE)).toEqual({
      ok: true,
      target: {
        universityKey: "yonsei",
        departmentKey: "biz",
        mainTrack: "교과",
        admissionTrack: "추천형",
        subjectReflection: null,
      },
    });
    expect(mockDepartments).toHaveBeenCalledWith("yonsei");
  });

  test("반영교과 전체는 null, 고른 값은 그대로다", async () => {
    expect(
      await resolveAdmissionTarget({
        ...CASCADE,
        subjectReflection: NO_SUBJECT_REFLECTION_LABEL,
      }),
    ).toMatchObject({ ok: true, target: { subjectReflection: null } });
    expect(
      await resolveAdmissionTarget({
        ...CASCADE,
        subjectReflection: "국수영",
      }),
    ).toMatchObject({ ok: true, target: { subjectReflection: "국수영" } });
  });

  test("고른 이름이 목록에 없으면 실패다", async () => {
    mockDepartments.mockResolvedValue({ data: [], error: null });
    expect(await resolveAdmissionTarget(CASCADE)).toEqual({ ok: false });
  });

  test("대학 목록 조회가 실패하면 실패다", async () => {
    mockUniversities.mockResolvedValue({ data: [], error: new Error("x") });
    expect(await resolveAdmissionTarget(CASCADE)).toEqual({ ok: false });
  });

  test("학과 목록 조회가 실패하면 고른 이름이 있어도 실패다", async () => {
    mockDepartments.mockResolvedValue({
      data: [{ department_key: "biz", department_name: "경영학과" }],
      error: new Error("x"),
    });
    expect(await resolveAdmissionTarget(CASCADE)).toEqual({ ok: false });
  });
});
