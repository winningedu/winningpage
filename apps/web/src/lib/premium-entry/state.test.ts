// @vitest-environment jsdom
import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "@/lib/http/client";
import {
  holdRequests,
  releaseRequests,
  saveEntry,
} from "@/lib/premium-entry/state";
import { ENTRY_A, stubFetch, stubLocation } from "@/lib/premium-entry/testkit";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "c1" }, access_token: "t" } },
      }),
    },
  },
}));

beforeEach(() => {
  releaseRequests();
  sessionStorage.clear();
  stubLocation();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("진입 헤더", () => {
  test("진입 중에는 허용 목록의 요청에만 세션 번호를 싣는다", async () => {
    const fetchSpy = stubFetch();
    saveEntry(ENTRY_A);

    await api.get("inquiry/reports", { searchParams: { page: 1 } });
    await api.get("mypage/header-profile");
    await api.get("inquiry/session");

    const sent = fetchSpy.mock.calls.map(([request]) =>
      request.headers.get(PREMIUM_ENTRY_HEADER),
    );
    // inquiry/session 은 POST 만 허용 목록에 있다.
    expect(sent).toEqual([ENTRY_A.sessionId, null, null]);
  });
});

describe("진입이 바뀌는 동안", () => {
  test("진입 라우트 말고는 어떤 요청도 나가지 않는다", async () => {
    const fetchSpy = stubFetch();
    saveEntry(ENTRY_A);
    // 토큰을 기다리는 중에 멈춤이 걸려도 막는다.
    const pending = api.post("inquiry/submission", { json: {} });
    holdRequests();

    await expect(pending).rejects.toThrow();
    await expect(api.put("student-profile", { json: {} })).rejects.toThrow();
    await api.post("console/entry/end");

    const paths = fetchSpy.mock.calls.map(
      ([request]) => new URL(request.url).pathname,
    );
    expect(paths).toEqual(["/api/console/entry/end"]);
  });
});
