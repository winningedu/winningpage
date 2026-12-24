// 입결 대학, 학과, 전형 행 조회: { data, error } 모양과 실패 정규화를 지킨다(훅의 loading 이 고착되지 않게).

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import {
  fetchAdmissionDepartments,
  fetchAdmissionTrackRows,
  fetchAdmissionUniversities,
} from "@/lib/diagnosisAdmissionMasterQueries";
import { ApiError } from "@/lib/http/client";

function serverReturns(body: unknown) {
  mocks.get.mockReturnValue({
    json: async (schema: { parse: (v: unknown) => unknown }) =>
      schema.parse(body),
  });
}

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("fetchAdmissionUniversities", () => {
  test("items 를 data 로 돌려준다", async () => {
    const items = [{ university_key: "u1", university_name: "가대학" }];
    serverReturns({ items });
    expect(await fetchAdmissionUniversities()).toEqual({
      data: items,
      error: null,
    });
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/admission-universities", {
      signal: undefined,
    });
  });

  test("실패는 던지지 않고 빈 data 와 error 로 돌려준다", async () => {
    const error = new ApiError({ status: null, code: "NETWORK", detail: "x" });
    mocks.get.mockReturnValue({
      json: async () => {
        throw error;
      },
    });
    expect(await fetchAdmissionUniversities()).toEqual({ data: [], error });
  });
});

describe("fetchAdmissionDepartments", () => {
  test("대학 키가 없으면 서버를 부르지 않는다", async () => {
    expect(await fetchAdmissionDepartments(null)).toEqual({
      data: [],
      error: null,
    });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("대학 키로 학과를 읽는다", async () => {
    const items = [{ department_key: "d1", department_name: "가학과" }];
    serverReturns({ items });
    expect(await fetchAdmissionDepartments("u1")).toEqual({
      data: items,
      error: null,
    });
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/admission-departments", {
      searchParams: { universityKey: "u1" },
    });
  });
});

describe("fetchAdmissionTrackRows", () => {
  test("키 둘 중 하나라도 없으면 서버를 부르지 않는다", async () => {
    expect(await fetchAdmissionTrackRows("u1", null)).toEqual({
      data: [],
      error: null,
    });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("대학과 학과 키로 전형 행을 읽는다", async () => {
    const items = [
      {
        result_year: 2025,
        main_track: "교과",
        admission_track: "일반전형",
        subject_reflection: null,
        grade_50: 2.1,
        grade_70: 2.9,
      },
    ];
    serverReturns({ items });
    expect(await fetchAdmissionTrackRows("u1", "d1")).toEqual({
      data: items,
      error: null,
    });
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/admission-tracks", {
      searchParams: { universityKey: "u1", departmentKey: "d1" },
    });
  });
});
