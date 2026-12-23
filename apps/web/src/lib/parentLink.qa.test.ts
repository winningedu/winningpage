// QA 학부모가 QA 가 아닌 자녀를 연결하려 할 때 서버가 돌려주는 안내 문구가 화면까지 가는지 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { post },
}));

import { ApiError } from "@/lib/http/client";
import { requestParentLink } from "@/lib/parentLink";

const QA_MESSAGE = "QA 계정이라 이 기능은 작동하지 않아요.";

function serverFails(error: unknown) {
  post.mockReturnValue({
    json: async () => {
      throw error;
    },
  });
}

function problemError(status: number, code: string, detail: string) {
  return new ApiError({
    status,
    code,
    detail,
    problem: { type: "about:blank", title: "t", status, detail, code },
  });
}

describe("requestParentLink QA 차단", () => {
  beforeEach(() => post.mockReset());

  test("서버가 QA 안내 문구로 거절하면 그 문구를 그대로 보여 준다", async () => {
    serverFails(problemError(403, "QA_ACCOUNT_RESTRICTED", QA_MESSAGE));

    const result = await requestParentLink("ABCDEF");

    expect(result).toEqual({
      ok: false,
      reason: "qa_restricted",
      message: QA_MESSAGE,
    });
  });

  test("알 수 없는 오류 원문은 여전히 감춘다", async () => {
    serverFails(problemError(500, "INTERNAL_ERROR", "boom internal"));

    const result = await requestParentLink("ABCDEF");

    expect(result).toMatchObject({ ok: false, reason: "unknown" });
    expect(JSON.stringify(result)).not.toContain("boom internal");
  });
});
