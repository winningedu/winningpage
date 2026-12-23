// @vitest-environment jsdom
// NICE 본인확인 표준창 호출. 서버는 problem 으로 실패를 알리고, 콜백은 postMessage 로 결과를 보낸다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const kit = vi.hoisted(() => ({
  post: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { post: kit.post },
}));

import { ApiError } from "@/lib/http/client";
import {
  fetchIdentityMobile,
  runIdentityVerification,
} from "@/pages/signup/identityVerification";

interface FakePopup {
  closed: boolean;
  close: ReturnType<typeof vi.fn>;
  location: { replace: ReturnType<typeof vi.fn> };
}

function openPopup(): FakePopup {
  const popup: FakePopup = {
    closed: false,
    close: vi.fn(() => {
      popup.closed = true;
    }),
    location: { replace: vi.fn() },
  };
  vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  return popup;
}

/** 서버가 JSON 으로 돌려준 값을 .json(schema) 가 파싱하는 것처럼 흉내 낸다. */
function respondWith(body: unknown) {
  kit.post.mockReturnValue({
    json: async (schema: { parse: (value: unknown) => unknown }) =>
      schema.parse(body),
  });
}

function failWith(error: unknown) {
  kit.post.mockReturnValue({
    json: async () => {
      throw error;
    },
  });
}

function problem(code: string, status = 500) {
  return new ApiError({ status, code, detail: "서버 문구" });
}

function callbackMessage(payload: Record<string, unknown>) {
  window.dispatchEvent(
    new MessageEvent("message", {
      origin: window.location.origin,
      data: { type: "nice-identity", ...payload },
    }),
  );
}

beforeEach(() => {
  localStorage.clear();
  kit.post.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runIdentityVerification", () => {
  test("표준창 URL 을 받아 팝업을 보내고 콜백 결과를 돌려준다", async () => {
    const popup = openPopup();
    respondWith({
      auth_url: "https://nice.test/auth",
      request_id: "WEreq1",
      expires_in: 600,
    });

    const pending = runIdentityVerification({ purpose: "signup" });
    await vi.waitFor(() =>
      expect(popup.location.replace).toHaveBeenCalledWith(
        "https://nice.test/auth",
      ),
    );
    callbackMessage({
      ok: true,
      verify: "success",
      rid: "WEreq1",
      is_under14: "false",
      age: 46,
      mobile: "01012345678",
    });

    expect(await pending).toEqual({
      ok: true,
      requestId: "WEreq1",
      isUnder14: false,
      age: 46,
      mobile: "01012345678",
    });
    expect(kit.post).toHaveBeenCalledWith("nice-identity-start", {
      json: { purpose: "signup" },
    });
  });

  test("서버가 problem 으로 거절하면 code 로 안내 문구를 고르고 팝업을 닫는다", async () => {
    const popup = openPopup();
    failWith(problem("rate_limited", 429));

    const result = await runIdentityVerification();

    expect(result).toEqual({
      ok: false,
      reason: "rate_limited",
      message: "본인확인 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
    });
    expect(popup.close).toHaveBeenCalled();
  });

  test("모르는 code 는 unknown 문구로 안내한다", async () => {
    openPopup();
    failWith(problem("HTTP_500"));

    expect(await runIdentityVerification()).toMatchObject({
      ok: false,
      reason: "unknown",
      message: "잠시 후 다시 시도해 주세요.",
    });
  });

  test("서버 응답이 없으면 network 로 안내한다", async () => {
    openPopup();
    failWith(new ApiError({ status: null, code: "NETWORK", detail: "x" }));

    expect(await runIdentityVerification()).toMatchObject({
      ok: false,
      reason: "network",
    });
  });

  test("팝업이 막히면 서버를 부르지 않고 popup_blocked", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);

    expect(await runIdentityVerification()).toMatchObject({
      ok: false,
      reason: "popup_blocked",
    });
    expect(kit.post).not.toHaveBeenCalled();
  });

  test("콜백이 실패 reason 을 보내면 그 문구로 돌려준다", async () => {
    const popup = openPopup();
    respondWith({
      auth_url: "https://nice.test/auth",
      request_id: "WEreq1",
      expires_in: 600,
    });

    const pending = runIdentityVerification();
    await vi.waitFor(() => expect(popup.location.replace).toHaveBeenCalled());
    callbackMessage({ ok: false, verify: "failed", reason: "guardian_age" });

    expect(await pending).toEqual({
      ok: false,
      reason: "guardian_age",
      message: "법정대리인 본인확인은 만 14세 이상만 가능합니다.",
    });
  });

  test("창이 닫혔어도 콜백이 localStorage 에 남긴 최근 결과를 쓴다", async () => {
    vi.useFakeTimers();
    const popup = openPopup();
    respondWith({
      auth_url: "https://nice.test/auth",
      request_id: "WEreq1",
      expires_in: 600,
    });

    const pending = runIdentityVerification();
    await vi.advanceTimersByTimeAsync(0);
    localStorage.setItem(
      "winning:nice-identity",
      JSON.stringify({
        at: Date.now(),
        payload: {
          ok: true,
          verify: "success",
          rid: "WEreq1",
          is_under14: "",
          age: "",
          mobile: "",
        },
      }),
    );
    popup.closed = true;
    await vi.advanceTimersByTimeAsync(600);

    expect(await pending).toEqual({
      ok: true,
      requestId: "WEreq1",
      isUnder14: null,
      age: null,
      mobile: "",
    });
    expect(localStorage.getItem("winning:nice-identity")).toBeNull();
    vi.useRealTimers();
  });
});

describe("fetchIdentityMobile", () => {
  test("requestId 로 조회한 mobile 을 돌려준다", async () => {
    respondWith({ mobile: "01012345678" });

    expect(await fetchIdentityMobile("WEreq1")).toBe("01012345678");
    expect(kit.post).toHaveBeenCalledWith("nice-identity-result", {
      json: { requestId: "WEreq1" },
    });
  });

  test("requestId 가 비면 부르지 않고 빈 문자열", async () => {
    expect(await fetchIdentityMobile("")).toBe("");
    expect(kit.post).not.toHaveBeenCalled();
  });

  test("실패하면 조용히 빈 문자열", async () => {
    failWith(problem("not_found", 404));

    expect(await fetchIdentityMobile("WEreq1")).toBe("");
  });
});
