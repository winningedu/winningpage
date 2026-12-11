// 입결 컷 조회: GET /api/diagnosis/admission-cuts 결과를 객체, null, ADMISSION_FETCH_ERROR 셋으로 가른다(F-22).

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import {
  ADMISSION_FETCH_ERROR,
  fetchAdmissionCuts,
} from "@/lib/diagnosisAdmissionCuts";
import { ApiError } from "@/lib/http/client";

const query = {
  universityKey: "u1",
  departmentKey: "d1",
  mainTrack: "교과",
  admissionTrack: "일반전형",
};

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

describe("fetchAdmissionCuts", () => {
  test("4단이 덜 찼으면 서버를 부르지 않고 null 이다", async () => {
    expect(
      await fetchAdmissionCuts({ ...query, admissionTrack: "" }),
    ).toBeNull();
    expect(await fetchAdmissionCuts(null)).toBeNull();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("컷이 있으면 객체를 돌려준다", async () => {
    const cut = { cut50: 2.1, cut70: 2.9, finalAvg: null, year: 2025 };
    serverReturns({ cut });
    expect(await fetchAdmissionCuts(query)).toEqual(cut);
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/admission-cuts", {
      searchParams: query,
    });
  });

  test("subjectReflection 이 있으면 쿼리에 싣는다", async () => {
    serverReturns({ cut: null });
    await fetchAdmissionCuts({ ...query, subjectReflection: "국영수" });
    expect(mocks.get).toHaveBeenCalledWith("diagnosis/admission-cuts", {
      searchParams: { ...query, subjectReflection: "국영수" },
    });
  });

  test("정상 조회에 컷이 없으면 null 이다(영구 부재)", async () => {
    serverReturns({ cut: null });
    expect(await fetchAdmissionCuts(query)).toBeNull();
  });

  test("조회가 실패하면 센티널이다(일시 오류, 예외를 던지지 않는다)", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 500, code: "X", detail: "x" });
      },
    });
    expect(await fetchAdmissionCuts(query)).toBe(ADMISSION_FETCH_ERROR);
  });
});
