// @vitest-environment jsdom
import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "@/lib/http/client";
import {
  ENTRY_A,
  ENTRY_B,
  endedProblem,
  stubFetch,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";
import {
  currentEntry,
  holdRequests,
  releaseRequests,
  STUDENT_LIST_PATH,
  saveEntry,
  takeEndedNotice,
} from "@/lib/premium-entry/state";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "c1" }, access_token: "t" } },
      }),
    },
  },
}));

let location: ReturnType<typeof stubLocation>;

beforeEach(() => {
  releaseRequests();
  sessionStorage.clear();
  location = stubLocation();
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

describe("진입 중인데 세션 번호가 없으면", () => {
  test.each([
    ["빈 문자열", { ...ENTRY_A, sessionId: "" }],
    ["undefined", { ...ENTRY_A, sessionId: undefined }],
  ])("세션 번호가 %s 이면 요청을 내보내지 않는다", async (_, stored) => {
    const fetchSpy = stubFetch();
    sessionStorage.setItem("premium-entry", JSON.stringify(stored));

    await expect(
      api.post("inquiry/submission", { json: {} }),
    ).rejects.toThrow();
    await expect(api.put("student-profile", { json: {} })).rejects.toThrow();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(location.replace).toHaveBeenCalledWith(STUDENT_LIST_PATH);
  });
});

describe("서버가 진입이 끝났다고 답하면", () => {
  test("상태와 연동값을 비우고 학생 목록으로 문서를 새로 연다", async () => {
    stubFetch(endedProblem);
    saveEntry(ENTRY_A);
    sessionStorage.setItem("growth:handoff", "{}");

    await expect(api.get("inquiry/reports")).rejects.toThrow();

    expect(location.replace).toHaveBeenCalledWith("/teacher/students");
    expect(currentEntry()).toBeNull();
    expect(sessionStorage.getItem("growth:handoff")).toBeNull();
    expect(takeEndedNotice()).toBe(true);
    expect(takeEndedNotice()).toBe(false);
    // 비운 뒤 문서를 떠나기 전까지도 헤더 없는 요청은 나가지 않는다.
    await expect(api.get("inquiry/reports")).rejects.toThrow(
      "진입이 바뀌는 중",
    );
  });

  test("앞 세션에 대한 늦은 답은 지금 진입을 끝내지 않는다", async () => {
    stubFetch(() => {
      saveEntry(ENTRY_B);
      return endedProblem();
    });
    saveEntry(ENTRY_A);

    await expect(api.get("inquiry/reports")).rejects.toThrow();

    expect(location.replace).not.toHaveBeenCalled();
    expect(currentEntry()).toEqual(ENTRY_B);
  });
});
