// performanceBootstrapQueryOptions: GET /api/performance/bootstrap. 토큰은 공용 클라이언트가 붙이므로 호출부가 헤더를 싣지 않는다.

import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { onAuthStateChange: vi.fn() } },
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));

import { performanceBootstrapQueryOptions } from "@/lib/queryClient";

beforeEach(() => {
  mocks.get.mockReset();
  mocks.get.mockReturnValue({ json: async () => ({}) });
});

describe("performanceBootstrapQueryOptions", () => {
  test("bootstrap 를 signal 과 함께 GET 하고 Authorization 헤더는 싣지 않는다", async () => {
    await new QueryClient()
      .fetchQuery(performanceBootstrapQueryOptions("user-1", "tok"))
      .catch(() => undefined);

    expect(mocks.get).toHaveBeenCalledTimes(1);
    const [path, options] = mocks.get.mock.calls[0] as [
      string,
      { signal: AbortSignal; headers?: unknown },
    ];
    expect(path).toBe("performance/bootstrap");
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options.headers).toBeUndefined();
  });

  test("userId 나 accessToken 이 없으면 조회하지 않는다", () => {
    expect(performanceBootstrapQueryOptions(null, "tok").enabled).toBe(false);
    expect(performanceBootstrapQueryOptions("user-1", null).enabled).toBe(
      false,
    );
    expect(performanceBootstrapQueryOptions("user-1", "tok").enabled).toBe(
      true,
    );
  });
});
