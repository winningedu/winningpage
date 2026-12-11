// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ky 클라이언트(@/lib/http/client)는 세션의 토큰을 supabase 에서 읽는다.
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

import { sendPhoneCode, verifyPhoneCode } from "@/lib/phoneVerification";

const fetchMock = vi.fn();
const bodies = new WeakMap<Request, string>();

// Node 의 Request 는 상대 URL 을 해석하지 못해서 브라우저처럼 문서 주소 기준으로 풀어 준다.
function stubBrowserRequest() {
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
}

beforeEach(() => {
  stubBrowserRequest();
  // 요청 본문은 ky 가 읽고 나면 다시 읽을 수 없어서 호출 시점에 복사해 둔다.
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.set(request, await request.clone().text());
    return fetchMock(request);
  });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function lastRequest() {
  const [request] = fetchMock.mock.calls.at(-1) as [Request];
  return request;
}

function sentBody() {
  return JSON.parse(bodies.get(lastRequest()) ?? "null");
}

const SEND_OK = {
  expires_in: 180,
  cooldown: 60,
  dry_run: false,
  channel: "alimtalk",
};

const okResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const problemResponse = (
  status: number,
  code: string,
  detail: string,
  extra: Record<string, unknown> = {},
) =>
  new Response(
    JSON.stringify({
      type: "about:blank",
      title: "x",
      status,
      code,
      detail,
      ...extra,
    }),
    { status, headers: { "content-type": "application/problem+json" } },
  );

describe("sendPhoneCode 요청", () => {
  it("옵션이 없으면 위닝 가입과 같은 본문만 /api/send-phone-code 로 보낸다", async () => {
    fetchMock.mockResolvedValue(okResponse(SEND_OK));

    await sendPhoneCode("010-1234-5678", "signup");

    expect(new URL(lastRequest().url).pathname).toBe("/api/send-phone-code");
    expect(lastRequest().method).toBe("POST");
    expect(sentBody()).toEqual({ phone: "01012345678", purpose: "signup" });
  });

  it("소속코드를 tenant_code로 실어 보낸다", async () => {
    fetchMock.mockResolvedValue(okResponse(SEND_OK));

    await sendPhoneCode("01012345678", "signup", { tenantCode: "ABCDEFGH" });

    expect(sentBody()).toEqual({
      phone: "01012345678",
      purpose: "signup",
      tenant_code: "ABCDEFGH",
    });
  });

  it("기타 소속은 catch_all로 실어 보낸다", async () => {
    fetchMock.mockResolvedValue(okResponse(SEND_OK));

    await sendPhoneCode("01012345678", "signup", { catchAll: true });

    expect(sentBody()).toEqual({
      phone: "01012345678",
      purpose: "signup",
      catch_all: true,
    });
  });

  it("형식이 틀린 번호는 서버에 묻지 않고 invalid_phone 으로 돌려준다", async () => {
    const result = await sendPhoneCode("123");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: false,
      reason: "invalid_phone",
      message: "휴대폰 번호 형식이 올바르지 않습니다.",
    });
  });
});

describe("sendPhoneCode 결과", () => {
  it("성공하면 만료, 쿨타임, dry run 을 돌려준다", async () => {
    fetchMock.mockResolvedValue(okResponse({ ...SEND_OK, dry_run: true }));

    expect(await sendPhoneCode("01012345678", "signup")).toEqual({
      ok: true,
      expiresIn: 180,
      cooldown: 60,
      dryRun: true,
    });
  });

  it("problem code 를 reason 으로, detail 을 message 로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(409, "phone_taken", "중복된 전화번호입니다."),
    );

    expect(await sendPhoneCode("01012345678", "signup")).toEqual({
      ok: false,
      reason: "phone_taken",
      message: "중복된 전화번호입니다.",
    });
  });

  it("한도에 걸리면 retry_after 를 retryAfter 로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(429, "cooldown", "잠시 후에 다시 시도해 주세요.", {
        retry_after: 42,
      }),
    );

    expect(await sendPhoneCode("01012345678", "signup")).toEqual({
      ok: false,
      reason: "cooldown",
      message: "잠시 후에 다시 시도해 주세요.",
      retryAfter: 42,
    });
  });

  it("서버 응답이 없으면 network 로 돌려준다", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await sendPhoneCode("01012345678", "signup")).toEqual({
      ok: false,
      reason: "network",
      message: "연결 상태를 확인한 뒤 다시 시도해 주세요.",
    });
  });

  it("problem 이 아닌 오류 응답은 unknown 으로 돌려준다", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 502 }));

    expect(await sendPhoneCode("01012345678", "signup")).toEqual({
      ok: false,
      reason: "unknown",
      message: "잠시 후 다시 시도해 주세요.",
    });
  });

  it("성공 응답이 계약과 다르면 unknown 으로 돌려준다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValue(okResponse({ expiresIn: 180 }));

    expect(await sendPhoneCode("01012345678", "signup")).toMatchObject({
      ok: false,
      reason: "unknown",
    });
  });
});

describe("verifyPhoneCode", () => {
  it("번호를 정규화하고 코드를 다듬어 purpose 와 함께 보낸다", async () => {
    fetchMock.mockResolvedValue(okResponse({ verified: true }));

    const result = await verifyPhoneCode("010-1234-5678", " 123456 ", "signup");

    expect(new URL(lastRequest().url).pathname).toBe("/api/verify-phone-code");
    expect(sentBody()).toEqual({
      phone: "01012345678",
      code: "123456",
      purpose: "signup",
    });
    expect(result).toEqual({ ok: true });
  });

  it("purpose 를 안 주면 본문에 싣지 않는다", async () => {
    fetchMock.mockResolvedValue(okResponse({ verified: true }));

    await verifyPhoneCode("01012345678", "123456");

    expect(sentBody()).toEqual({ phone: "01012345678", code: "123456" });
  });

  it("틀린 코드는 남은 횟수를 message 와 remainingAttempts 에 담는다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(400, "code_mismatch", "인증번호가 일치하지 않습니다.", {
        remaining_attempts: 3,
      }),
    );

    expect(await verifyPhoneCode("01012345678", "000000")).toEqual({
      ok: false,
      reason: "code_mismatch",
      message: "인증번호가 일치하지 않습니다. (3회 남음)",
      remainingAttempts: 3,
    });
  });

  it("그 밖의 실패는 code 와 detail 을 그대로 돌려준다", async () => {
    fetchMock.mockResolvedValue(
      problemResponse(
        400,
        "code_expired",
        "인증번호가 만료되었습니다. 다시 요청해 주세요.",
      ),
    );

    expect(await verifyPhoneCode("01012345678", "123456")).toEqual({
      ok: false,
      reason: "code_expired",
      message: "인증번호가 만료되었습니다. 다시 요청해 주세요.",
    });
  });

  it("서버 응답이 없으면 network 로 돌려준다", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await verifyPhoneCode("01012345678", "123456")).toMatchObject({
      ok: false,
      reason: "network",
    });
  });
});
