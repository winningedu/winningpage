// 사이트 키와 프리미엄 여부로 최종 설정을 만드는 한 곳을 고정한다.
import { describe, expect, it } from "vitest";
import { resolveSiteConfig, SITES } from "#core/sites/sites.js";

describe("resolveSiteConfig", () => {
  it.each(["winning", "schoolmentor"] as const)(
    "프리미엄이 아니면 %s 설정 그대로다",
    (key) => {
      expect(resolveSiteConfig(key, false)).toEqual(SITES[key]);
    },
  );

  it("프리미엄이면 스위치를 덮어쓰고 원본은 바꾸지 않는다", () => {
    expect(resolveSiteConfig("winning", true).features).toEqual({
      ...SITES.winning.features,
      premiumSite: true,
      tenantServiceGate: true,
      premium: false,
      callmentor: false,
      coupons: false,
      kakaoChatPreview: false,
      checkout: false,
      signup: false,
    });
    expect(SITES.winning.features.premiumSite).toBe(false);
  });
});
