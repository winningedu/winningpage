// 리포트 읽기: GET /api/diagnosis/report, /api/diagnosis/reports 를 부르고, 실패는 예전처럼 값(null, 빈 배열)으로 접는다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import {
  fetchDiagnosisReport,
  fetchDiagnosisStudentName,
  listDiagnosisReports,
} from "@/lib/diagnosisReportQueries";
import { ApiError } from "@/lib/http/client";

const ATTEMPT = "44444444-4444-4444-8444-444444444444";
const PROFILE = "22222222-2222-4222-8222-222222222222";

const row = {
  attempt_id: ATTEMPT,
  profile_id: PROFILE,
  created_at: "2026-11-01T00:00:00Z",
  diagnosed_at: "2026-11-01T00:00:00Z",
  schema_version: "v3",
  payload: { pages: [] },
  snapshot: {},
};

function serverReturns(body: unknown) {
  mocks.get.mockReturnValue({
    json: async (schema: { parse: (v: unknown) => unknown }) =>
      schema.parse(body),
  });
}
function serverFails(error: unknown) {
  mocks.get.mockReturnValue({
    json: async () => {
      throw error;
    },
  });
}

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("fetchDiagnosisReport", () => {
  test("attemptId 로 한 건을 읽는다", async () => {
    serverReturns(row);
    expect(await fetchDiagnosisReport(ATTEMPT)).toEqual(row);
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/report", {
      searchParams: { attemptId: ATTEMPT },
    });
  });

  test("404 는 null 이다(없음과 권한없음을 구분하지 않는다)", async () => {
    serverFails(new ApiError({ status: 404, code: "NOT_FOUND", detail: "x" }));
    expect(await fetchDiagnosisReport(ATTEMPT)).toBeNull();
  });

  test("네트워크 오류도 null 이다", async () => {
    serverFails(new ApiError({ status: null, code: "NETWORK", detail: "x" }));
    expect(await fetchDiagnosisReport(ATTEMPT)).toBeNull();
  });
});

describe("listDiagnosisReports", () => {
  test("profileId 의 목록 items 를 돌려준다", async () => {
    const items = [
      {
        attempt_id: ATTEMPT,
        diagnosed_at: "2026-11-01T00:00:00Z",
        schema_version: "v3",
      },
    ];
    serverReturns({ items });
    expect(await listDiagnosisReports(PROFILE)).toEqual(items);
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/reports", {
      searchParams: { profileId: PROFILE },
    });
  });

  test("실패하면 빈 배열이다", async () => {
    serverFails(new ApiError({ status: 500, code: "X", detail: "x" }));
    expect(await listDiagnosisReports(PROFILE)).toEqual([]);
  });
});

describe("fetchDiagnosisStudentName", () => {
  test("본인 프로필 이름을 돌려준다", async () => {
    serverReturns({ name: "김학생" });
    expect(await fetchDiagnosisStudentName()).toBe("김학생");
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/student-name", {
      signal: undefined,
    });
  });

  test("이름이 없으면 빈 문자열이다", async () => {
    serverReturns({ name: null });
    expect(await fetchDiagnosisStudentName()).toBe("");
  });

  test("실패해도 빈 문자열이다(파일명만 비는 부가 정보다)", async () => {
    serverFails(new ApiError({ status: 500, code: "X", detail: "x" }));
    expect(await fetchDiagnosisStudentName()).toBe("");
  });
});

describe("취소 신호", () => {
  test("세 조회 모두 받은 signal 을 api 에 넘긴다", async () => {
    const { signal } = new AbortController();
    serverReturns({ items: [] });
    await listDiagnosisReports(PROFILE, signal);
    serverReturns(row);
    await fetchDiagnosisReport(ATTEMPT, signal);
    serverReturns({ name: null });
    await fetchDiagnosisStudentName(signal);
    expect(mocks.get.mock.calls.map((call) => call[1]?.signal)).toEqual([
      signal,
      signal,
      signal,
    ]);
  });
});
