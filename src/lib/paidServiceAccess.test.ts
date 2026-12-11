// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { postMock, hasSessionMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
  hasSessionMock: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  hasSession: hasSessionMock,
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await postMock(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";
import { openPaidServiceOrAlert } from "@/lib/paidServiceAccess";

// 카드 컨텍스트가 어느 서비스 키로 매핑되는지는 create-service-ticket 요청 바디로만
// 관찰된다(getPaidServiceConfig는 비공개), 공개 진입점으로 검증한다.
async function resolvedServiceKey(service: Record<string, string>) {
  await openPaidServiceOrAlert(undefined, service);
  const call = postMock.mock.calls[0];
  if (!call) return null;
  const init = call[1] as { json: { service_key: string } };
  return init.json.service_key;
}

describe("openPaidServiceOrAlert 서비스 키 매핑", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hasSessionMock.mockResolvedValue(true);
    postMock.mockResolvedValue({ service_key: "x" });
    vi.spyOn(window, "alert").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    postMock.mockReset();
    hasSessionMock.mockReset();
  });

  test("이름에 성장설계가 있으면 growth 키로 티켓을 요청한다", async () => {
    expect(await resolvedServiceKey({ name: "위닝 성장설계" })).toBe("growth");
  });

  test("슬러그가 growth여도 growth 키로 매핑된다", async () => {
    expect(await resolvedServiceKey({ slug: "growth" })).toBe("growth");
  });

  test("이름에 심화탐구가 있으면 inquiry 키로 매핑된다", async () => {
    expect(await resolvedServiceKey({ name: "위닝 심화탐구" })).toBe("inquiry");
    expect(await resolvedServiceKey({ name: "심화 탐구" })).toBe("inquiry");
  });

  test("슬러그가 inquiry여도 inquiry 키로 매핑된다", async () => {
    expect(await resolvedServiceKey({ slug: "inquiry" })).toBe("inquiry");
  });

  test("기존 수행평가 매핑은 그대로다", async () => {
    expect(await resolvedServiceKey({ name: "수행평가" })).toBe("suhaeng");
  });
});

describe("openPaidServiceOrAlert 실패 안내", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hasSessionMock.mockResolvedValue(true);
    vi.spyOn(window, "alert").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    postMock.mockReset();
    hasSessionMock.mockReset();
  });

  test("세션이 없으면 요청 없이 유료 안내를 띄운다", async () => {
    hasSessionMock.mockResolvedValue(false);
    await openPaidServiceOrAlert(undefined, { name: "성장설계" });
    expect(postMock).not.toHaveBeenCalled();
    expect(window.alert).toHaveBeenCalledWith("유료결제이후 이용해주세요!");
  });

  test("서버 problem 의 detail 을 안내로 띄운다", async () => {
    postMock.mockRejectedValue(
      new ApiError({
        status: 403,
        code: "FORBIDDEN",
        detail: "이용 기간이 만료되었습니다.",
        problem: {
          type: "about:blank",
          title: "Forbidden",
          status: 403,
          detail: "이용 기간이 만료되었습니다.",
          code: "FORBIDDEN",
        },
      }),
    );
    await openPaidServiceOrAlert(undefined, { name: "성장설계" });
    expect(window.alert).toHaveBeenCalledWith("이용 기간이 만료되었습니다.");
  });

  test("problem 이 아닌 실패는 유료 안내를 띄운다", async () => {
    postMock.mockRejectedValue(
      new ApiError({
        status: 500,
        code: "HTTP_500",
        detail: "요청을 처리하지 못했어요.",
      }),
    );
    await openPaidServiceOrAlert(undefined, { name: "성장설계" });
    expect(window.alert).toHaveBeenCalledWith("유료결제이후 이용해주세요!");
  });
});
