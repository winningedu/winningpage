// requestParentLink: POST /api/mypage/parent-link 의 응답을 RequestParentLinkResult 로 옮긴다.
// getApprovedParentLink: GET /api/mypage/approved-parent-link 의 응답을 { id, parent_id } 로 옮긴다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { post: mocks.post, get: mocks.get },
}));

import { ApiError } from "@/lib/http/client";
import { getApprovedParentLink, requestParentLink } from "@/lib/parentLink";

function serverAnswers(mock: typeof mocks.post, body: unknown) {
  mock.mockReturnValue({ json: async () => body });
}

function serverFails(mock: typeof mocks.post, error: unknown) {
  mock.mockReturnValue({
    json: async () => {
      throw error;
    },
  });
}

beforeEach(() => {
  mocks.post.mockReset();
  mocks.get.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("requestParentLink", () => {
  test("입력을 코드 형태로 다듬어 본문에 싣고 성공 응답을 옮긴다", async () => {
    serverAnswers(mocks.post, {
      link_id: "l1",
      status: "approved",
      student_name: "김학생",
    });

    const result = await requestParentLink(" ab-cd12 ");

    expect(mocks.post).toHaveBeenCalledWith("mypage/parent-link", {
      json: { code: "ABCD12" },
    });
    expect(result).toEqual({
      ok: true,
      linkId: "l1",
      status: "approved",
      studentName: "김학생",
    });
  });

  test("서버가 사유 code 로 거절하면 그 사유의 안내 문구를 쓴다", async () => {
    serverFails(
      mocks.post,
      new ApiError({
        status: 409,
        code: "student_already_linked",
        detail: "student_already_linked",
        problem: {
          type: "about:blank",
          title: "t",
          status: 409,
          detail: "student_already_linked",
          code: "student_already_linked",
        },
      }),
    );

    expect(await requestParentLink("ABCDEF")).toEqual({
      ok: false,
      reason: "student_already_linked",
      message: "이미 다른 보호자와 연결된 학생이에요.",
    });
  });

  test("응답이 아예 없으면(네트워크) 알 수 없음으로 둔다", async () => {
    serverFails(
      mocks.post,
      new ApiError({ status: null, code: "NETWORK", detail: "x" }),
    );

    expect(await requestParentLink("ABCDEF")).toMatchObject({
      ok: false,
      reason: "unknown",
    });
  });
});

describe("getApprovedParentLink", () => {
  test("학생 id 가 없으면 읽지 않고 null 이다", async () => {
    expect(await getApprovedParentLink(null)).toBeNull();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  test("승인된 연결의 id 와 parent_id 를 돌려준다", async () => {
    serverAnswers(mocks.get, { link: { id: "l1", parent_id: "p1" } });

    expect(await getApprovedParentLink("s1")).toEqual({
      id: "l1",
      parent_id: "p1",
    });
    expect(mocks.get).toHaveBeenCalledWith("mypage/approved-parent-link", {
      searchParams: { student_id: "s1" },
    });
  });

  test("연결이 없으면 null 이다", async () => {
    serverAnswers(mocks.get, { link: null });

    expect(await getApprovedParentLink("s1")).toBeNull();
  });

  test("읽기 실패는 연결 없음으로 안전하게 처리한다", async () => {
    serverFails(mocks.get, new Error("boom"));

    expect(await getApprovedParentLink("s1")).toBeNull();
  });
});
