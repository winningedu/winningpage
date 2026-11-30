// lookupChild: POST /api/lookup-child 의 problem 응답을 LookupChildResult 로 옮긴다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  authHeader: vi.fn(),
}));

vi.mock("../config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: true } },
}));
vi.mock("./supabase", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("./apiFetch", () => ({ getAuthHeader: mocks.authHeader }));
vi.mock("./http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./http/client")>()),
  api: { post: mocks.post },
}));

import { ApiError } from "./http/client";
import { lookupChild } from "./parentLink";

function problemError(status: number, code: string, detail: string) {
  return new ApiError({
    status,
    code,
    detail,
    problem: { type: "about:blank", title: "t", status, detail, code },
  });
}

function serverFails(error: unknown) {
  mocks.post.mockReturnValue({
    json: async () => {
      throw error;
    },
  });
}

beforeEach(() => {
  mocks.post.mockReset();
  mocks.authHeader.mockReset();
  mocks.authHeader.mockResolvedValue({ Authorization: "Bearer t" });
});

describe("lookupChild", () => {
  test("정규화한 코드를 lookup-child 로 보내고 자녀 정보를 옮겨 준다", async () => {
    mocks.post.mockReturnValue({
      json: async () => ({
        child: {
          name: "김자녀",
          school: "가온고",
          school_type: "high",
          grade: null,
        },
        already_linked: true,
      }),
    });

    expect(await lookupChild(" ab-cdef ")).toEqual({
      ok: true,
      child: {
        name: "김자녀",
        school: "가온고",
        schoolType: "high",
        grade: null,
      },
      alreadyLinked: true,
    });
    expect(mocks.post).toHaveBeenCalledWith("lookup-child", {
      json: { code: "ABCDEF" },
    });
  });

  test("서버 오류는 code 를 reason 으로, detail 을 안내 문구로 쓴다", async () => {
    serverFails(
      problemError(
        429,
        "too_many_lookups",
        "조회 횟수가 많습니다. 잠시 후 다시 시도해 주세요.",
      ),
    );

    expect(await lookupChild("ABCDEF")).toEqual({
      ok: false,
      reason: "too_many_lookups",
      message: "조회 횟수가 많습니다. 잠시 후 다시 시도해 주세요.",
    });
  });

  test("로그인이 끊긴 오류는 reason not_authenticated 로 돌려준다", async () => {
    serverFails(
      problemError(
        401,
        "not_authenticated",
        "로그인이 만료되었습니다. 다시 로그인해 주세요.",
      ),
    );

    expect(await lookupChild("ABCDEF")).toMatchObject({
      ok: false,
      reason: "not_authenticated",
    });
  });

  test("로컬 세션이 없으면 요청하지 않고 not_authenticated 다", async () => {
    mocks.authHeader.mockResolvedValue(null);

    expect(await lookupChild("ABCDEF")).toMatchObject({
      ok: false,
      reason: "not_authenticated",
    });
    expect(mocks.post).not.toHaveBeenCalled();
  });

  test("응답이 없거나 problem 이 아니면 network 다", async () => {
    serverFails(new ApiError({ status: null, code: "TIMEOUT", detail: "t" }));
    expect(await lookupChild("ABCDEF")).toMatchObject({
      ok: false,
      reason: "network",
    });

    serverFails(new ApiError({ status: 502, code: "HTTP_502", detail: "x" }));
    expect(await lookupChild("ABCDEF")).toMatchObject({
      ok: false,
      reason: "network",
    });
  });

  test("그 밖의 오류(응답 모양 불일치 등)는 unknown 이다", async () => {
    serverFails(new Error("schema"));

    expect(await lookupChild("ABCDEF")).toMatchObject({
      ok: false,
      reason: "unknown",
    });
  });
});
