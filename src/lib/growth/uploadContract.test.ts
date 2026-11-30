// collectUploadUrl 이 만든 요청 본문이 서버 collectBody 계약과 맞는지 확인한다.
// 클라이언트와 서버가 각자 테스트만 통과하고 와이어 모양이 어긋났던 사고를 막는다.
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { getAuthHeaderMock, fetchMock } = vi.hoisted(() => ({
  getAuthHeaderMock: vi.fn(),
  fetchMock: vi.fn(),
}));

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

import { collectBody } from "../../../shared/growth/collect";
import { collectUploadUrl } from "./api";

const upload = {
  fileName: "a.pdf",
  mimeType: "application/pdf",
  byteSize: 10,
  gradeLabel: "고1" as const,
  semester: 1 as const,
  consent: true as const,
};

let sent = "";

beforeEach(() => {
  getAuthHeaderMock.mockResolvedValue({ Authorization: "Bearer tok" });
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
  vi.stubGlobal("fetch", async (request: Request) => {
    sent = await request.clone().text();
    return fetchMock(request);
  });
  fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
});

afterEach(() => {
  getAuthHeaderMock.mockReset();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("업로드 URL 요청 본문 계약", () => {
  test("collectUploadUrl 본문을 서버 collectBody 가 받아들인다", async () => {
    await collectUploadUrl(upload);
    const result = collectBody.safeParse(JSON.parse(sent));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.action).toBe("upload-url");
  });

  test("upload 로 감싼 본문은 서버가 거부한다", () => {
    expect(
      collectBody.safeParse({ action: "upload-url", upload }).success,
    ).toBe(false);
  });
});
