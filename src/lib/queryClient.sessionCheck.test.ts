// 킥 판정(sessionCheckQueryOptions): GET /api/session-check 의 problem 응답을 ok, kicked, unknown 으로 접는다.
// 오탐 방지가 최우선이라 SESSION_REVOKED 401 하나만 kicked 이고, 나머지는 전부 조용히 unknown 이다.

import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  authHeader: vi.fn(),
}));

vi.mock("./supabase", () => ({
  supabase: { auth: { onAuthStateChange: vi.fn() } },
}));
vi.mock("./apiFetch", () => ({
  apiFetch: vi.fn(),
  getAuthHeader: mocks.authHeader,
}));
vi.mock("./http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./http/client")>()),
  api: { get: mocks.get },
}));

import { ApiError } from "./http/client";
import { sessionCheckQueryOptions } from "./queryClient";

const check = () =>
  new QueryClient().fetchQuery(sessionCheckQueryOptions("user-1"));

function problem(status: number, code: string) {
  return new ApiError({
    status,
    code,
    detail: "d",
    problem: {
      type: "about:blank",
      title: "t",
      status,
      detail: "d",
      code,
    },
  });
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.authHeader.mockReset();
  mocks.authHeader.mockResolvedValue({ Authorization: "Bearer t" });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("sessionCheckQueryOptions", () => {
  test("200 이면 ok 이고 session-check 를 signal 과 함께 GET 한다", async () => {
    mocks.get.mockReturnValue({ json: async () => ({}) });

    expect(await check()).toBe("ok");
    expect(mocks.get).toHaveBeenCalledWith(
      "session-check",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  test("401 SESSION_REVOKED 만 kicked 이다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw problem(401, "SESSION_REVOKED");
      },
    });

    expect(await check()).toBe("kicked");
  });

  test("401 UNAUTHENTICATED 와 그 밖의 HTTP 오류는 unknown 이다", async () => {
    for (const error of [
      problem(401, "UNAUTHENTICATED"),
      problem(500, "INTERNAL_ERROR"),
      problem(403, "SESSION_REVOKED"),
    ]) {
      mocks.get.mockReturnValue({
        json: async () => {
          throw error;
        },
      });
      expect(await check()).toBe("unknown");
    }
  });

  test("네트워크 오류는 unknown 이고 경고만 남긴다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: null, code: "NETWORK", detail: "n" });
      },
    });

    expect(await check()).toBe("unknown");
    expect(console.warn).toHaveBeenCalled();
  });

  test("로컬 세션이 없으면 물어보지 않고 unknown 이다", async () => {
    mocks.authHeader.mockResolvedValue(null);

    expect(await check()).toBe("unknown");
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
