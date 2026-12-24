// 사이트 정체성(위닝에듀/스쿨멘토) — 같은 저장소를 Vercel 프로젝트 2개(winning /
// schoolmentor)로 배포하기 위한 빌드타임 상수다(env: VITE_SITE, vite.config.js가
// 빌드 시점에 값 존재를 한 번 더 검증한다).
//
// 브랜드 데이터 자체의 정본은 sites.ts(순수 데이터, env 비의존 — vite.config.js도
// 같은 데이터를 쓴다)다. 이 파일은 런타임에 VITE_SITE로 그중 하나를 고르기만 한다.

import {
  SITES,
  type SiteConfig,
  type SiteKey,
} from "@winning/core/sites/sites.js";
import { parseHiddenPrograms } from "@/config/programs";

export type { SiteConfig, SiteKey };

function resolveSiteKey(value: string | undefined): SiteKey {
  if (value === "winning" || value === "schoolmentor") return value;
  throw new Error(
    `VITE_SITE 누락/오류 — winning 또는 schoolmentor여야 합니다(현재: ${value})`,
  );
}

const baseSite = SITES[resolveSiteKey(import.meta.env.VITE_SITE)];

// 숨길 신규 서비스는 배포 환경별로 다르므로(Production에서만 숨김) 빌드타임 env로 덮어쓴다.
// 값이 비어 있으면 sites.ts의 기본값(빈 배열, 전부 노출)을 그대로 쓴다.
const hiddenPrograms = parseHiddenPrograms(
  import.meta.env.VITE_HIDDEN_PROGRAMS,
);

// 프리미엄 사이트(vip)는 위닝 빌드에 이 값 하나를 더해 만든다. 1차는 콜멘토도 닫는다.
const premiumOverrides =
  import.meta.env.VITE_PREMIUM_SITE === "1"
    ? {
        premiumSite: true,
        tenantServiceGate: true,
        premium: false,
        callmentor: false,
        coupons: false,
        kakaoChatPreview: false,
      }
    : {};

export const site: SiteConfig = {
  ...baseSite,
  features: {
    ...baseSite.features,
    ...premiumOverrides,
    hiddenPrograms: hiddenPrograms.length
      ? hiddenPrograms
      : baseSite.features.hiddenPrograms,
  },
};
