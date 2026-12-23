import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchEntitlement } from "@/lib/entitlement";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  hasSession: vi.fn(),
}));

vi.mock("@/lib/http/client", () => ({
  api: { post: mocks.post },
  hasSession: mocks.hasSession,
}));

// api.post(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
const reply = (body: unknown) =>
  mocks.post.mockReturnValue({
    json: async (schema: { parse: (value: unknown) => unknown }) =>
      schema.parse(body),
  });

const WINNING_BODY = {
  allowed: false,
  quotaRemaining: null,
  quotaTotal: null,
  planEndsAt: null,
  planLabel: null,
};

beforeEach(() => {
  mocks.post.mockReset();
  mocks.hasSession.mockReset();
  mocks.hasSession.mockResolvedValue(true);
});

describe("fetchEntitlement 서버 호출", () => {
  it("check-service-access 에 service_key 를 실어 api 클라이언트로 부른다", async () => {
    reply(WINNING_BODY);
    await fetchEntitlement("growth");
    expect(mocks.post).toHaveBeenCalledWith("check-service-access", {
      json: { service_key: "growth" },
    });
  });

  it("로그인 세션이 없으면 서버를 부르지 않고 판정 불가(null)다", async () => {
    mocks.hasSession.mockResolvedValue(false);
    const result = await fetchEntitlement("growth");
    expect(result.allowed).toBeNull();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("호출이 실패하면 판정 불가(null)다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.post.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    const result = await fetchEntitlement("growth");
    expect(result.allowed).toBeNull();
  });

  it("서버 판정과 회차 필드를 그대로 싣는다", async () => {
    reply({
      allowed: true,
      quotaRemaining: 2,
      quotaTotal: 6,
      planEndsAt: "2026-12-01",
      planLabel: "수행평가",
    });
    const result = await fetchEntitlement("suhaeng");
    expect(result).toMatchObject({
      allowed: true,
      quotaRemaining: 2,
      quotaTotal: 6,
      planEndsAt: "2026-12-01",
      planLabel: "수행평가",
    });
  });
});

describe("fetchEntitlement 기관 사유", () => {
  it("스쿨멘토 응답의 tenantReason 과 limitKind 를 그대로 싣는다", async () => {
    reply({
      allowed: true,
      quotaRemaining: 0,
      quotaTotal: 3,
      planEndsAt: "2026-12-01",
      planLabel: null,
      tenantReason: "month_cap",
      limitKind: "month",
    });
    const result = await fetchEntitlement("growth");
    expect(result.tenantReason).toBe("month_cap");
    expect(result.limitKind).toBe("month");
  });

  it("위닝 응답에는 두 필드가 없어 null 이다", async () => {
    reply(WINNING_BODY);
    const result = await fetchEntitlement("growth");
    expect(result.tenantReason).toBeNull();
    expect(result.limitKind).toBeNull();
  });
});
