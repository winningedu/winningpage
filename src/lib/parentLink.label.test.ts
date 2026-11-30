// 학부모 연결 안내 문구가 학생 화면과 같은 코드 이름을 쓰는지 본다.
// 스쿨멘토는 학생 고유코드, 위닝에듀는 연결코드다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  site: { key: "winning", features: { studentEnrollment: true } },
  rpc: vi.fn(),
  post: vi.fn(),
}));

vi.mock("../config/site", () => ({ site: mocks.site }));
vi.mock("./supabase", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("./apiFetch", () => ({
  getAuthHeader: async () => ({ Authorization: "Bearer t" }),
}));
vi.mock("./http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./http/client")>()),
  api: { post: mocks.post },
}));

import { ApiError } from "./http/client";
import { linkCodeLabel, lookupChild, requestParentLink } from "./parentLink";

// 서버 문구(detail)는 사이트 이름을 이미 담고 있다. 여기서는 detail 이 비었을 때 클라이언트가 고르는 문구를 본다.
function serverSays(reason: string) {
  mocks.post.mockReturnValue({
    json: async () => {
      throw new ApiError({
        status: 400,
        code: reason,
        detail: "",
        problem: {
          type: "about:blank",
          title: "t",
          status: 400,
          detail: "",
          code: reason,
        },
      });
    },
  });
}

describe("parentLink 코드 명칭", () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.post.mockReset();
  });

  test("스쿨멘토는 학생 고유코드로 안내한다", async () => {
    mocks.site.key = "schoolmentor";
    expect(linkCodeLabel()).toBe("학생 고유코드");

    serverSays("invalid_code_format");
    expect(await lookupChild("ABCDEF")).toMatchObject({
      message: "학생 고유코드 6자리를 정확히 입력해 주세요.",
    });
    serverSays("link_code_not_found");
    expect(await lookupChild("ABCDEF")).toMatchObject({
      message: "일치하는 학생 고유코드를 찾을 수 없습니다",
    });
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: "cannot_link_self" },
    });
    expect(await requestParentLink("ABCDEF")).toMatchObject({
      message: "본인의 학생 고유코드는 사용할 수 없습니다.",
    });
  });

  test("위닝에듀는 연결코드로 안내한다", async () => {
    mocks.site.key = "winning";
    expect(linkCodeLabel()).toBe("연결코드");

    serverSays("invalid_code_format");
    expect(await lookupChild("ABCDEF")).toMatchObject({
      message: "연결코드 6자리를 정확히 입력해 주세요.",
    });
    serverSays("link_code_not_found");
    expect(await lookupChild("ABCDEF")).toMatchObject({
      message: "일치하는 연결코드를 찾을 수 없습니다",
    });
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: "cannot_link_self" },
    });
    expect(await requestParentLink("ABCDEF")).toMatchObject({
      message: "본인의 연결코드는 사용할 수 없습니다.",
    });
  });
});
