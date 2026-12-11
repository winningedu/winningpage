import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get, put: mocks.put, post: mocks.post },
}));

import { ApiError } from "@/lib/http/client";
import {
  fetchStudentName,
  promoteGrade,
  saveStudentProfile,
  studentNameQuery,
} from "@/lib/student-profile/api";

const httpError = (status: number, code: string) =>
  new ApiError({ status, code, detail: "x" });

beforeEach(() => {
  mocks.get.mockReset();
  mocks.put.mockReset();
  mocks.post.mockReset();
});

describe("fetchStudentName", () => {
  test("GET student-profile/name 을 signal 과 함께 부르고 계약 스키마로 읽는다", async () => {
    const json = vi.fn(async () => ({ name: "QA학생" }));
    mocks.get.mockReturnValue({ json });
    const signal = new AbortController().signal;
    expect(await fetchStudentName(signal)).toBe("QA학생");
    expect(mocks.get).toHaveBeenCalledWith("student-profile/name", { signal });
    expect(json).toHaveBeenCalledTimes(1);
    expect(json.mock.calls[0]).toHaveLength(1);
  });
});

describe("studentNameQuery", () => {
  test("로그인 전에는 켜지지 않고, 키에 사용자를 싣는다", () => {
    expect(studentNameQuery(null).enabled).toBe(false);
    expect(studentNameQuery("u1").enabled).toBe(true);
    expect(studentNameQuery("u1").queryKey).toEqual([
      "student-profile",
      "name",
      "u1",
    ]);
  });
});

describe("saveStudentProfile", () => {
  test("PUT student-profile 로 보낸 칸만 보낸다", async () => {
    mocks.put.mockResolvedValue(new Response(null, { status: 204 }));
    const body = {
      grade: "고2" as const,
      semester: 2 as const,
      career: "교사",
    };
    expect(await saveStudentProfile(body)).toEqual({ ok: true });
    expect(mocks.put).toHaveBeenCalledWith("student-profile", { json: body });
  });

  test("요청 실패는 던지지 않고 ok false 다", async () => {
    mocks.put.mockRejectedValue(httpError(500, "INTERNAL_ERROR"));
    expect(await saveStudentProfile({ grade: "고1", semester: 1 })).toEqual({
      ok: false,
    });
  });
});

describe("promoteGrade", () => {
  test("POST student-profile/promote 로 학년과 학기를 보낸다", async () => {
    mocks.post.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await promoteGrade({ grade: 3, semester: 1 })).toEqual({ ok: true });
    expect(mocks.post).toHaveBeenCalledWith("student-profile/promote", {
      json: { grade: 3, semester: 1 },
    });
  });

  test("본인 행이 없으면(404) no_row, 그 밖의 실패는 db_error 다", async () => {
    mocks.post.mockRejectedValue(httpError(404, "STUDENT_PROFILE_NOT_FOUND"));
    expect(await promoteGrade({ grade: 2, semester: 1 })).toEqual({
      ok: false,
      reason: "no_row",
    });
    mocks.post.mockRejectedValue(httpError(500, "INTERNAL_ERROR"));
    expect(await promoteGrade({ grade: 2, semester: 1 })).toEqual({
      ok: false,
      reason: "db_error",
    });
  });
});
