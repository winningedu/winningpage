// 프리미엄 사이트 빌드 값(VITE_PREMIUM_SITE)이 스위치를 덮어쓰는지, 꺼져 있으면 그대로인지 고정한다.
import { SITES } from "@winning/core/sites/sites.ts";
import { afterEach, describe, expect, it, vi } from "vitest";

async function loadSite(siteKey: string, premiumSite: string) {
  vi.stubEnv("VITE_SITE", siteKey);
  vi.stubEnv("VITE_PREMIUM_SITE", premiumSite);
  vi.stubEnv("VITE_HIDDEN_PROGRAMS", "");
  vi.resetModules();
  return (await import("@/config/site")).site;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("프리미엄 사이트 표시", () => {
  it("켜면 기관 게이트를 켜고 유료 메뉴, 콜멘토, 쿠폰, 채팅 흉내를 끈다", async () => {
    const site = await loadSite("winning", "1");

    expect(site.features).toEqual({
      ...SITES.winning.features,
      premiumSite: true,
      tenantServiceGate: true,
      premium: false,
      callmentor: false,
      coupons: false,
      kakaoChatPreview: false,
    });
  });

  it.each(["winning", "schoolmentor"] as const)(
    "끄면 %s 설정값이 원본과 같다",
    async (siteKey) => {
      const site = await loadSite(siteKey, "");

      expect(site.features).toEqual(SITES[siteKey].features);
      expect(site.features.premiumSite).toBe(false);
    },
  );
});
