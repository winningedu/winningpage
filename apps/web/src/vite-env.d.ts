/// <reference types="vite/client" />

// 사이트 정체성 빌드 env — apps/web/src/config/site.ts, vite.config.js가 소비한다.
interface ImportMetaEnv {
  readonly VITE_SITE: string;
  readonly VITE_HIDDEN_PROGRAMS?: string;
  readonly VITE_PREMIUM_SITE?: string;
  readonly VITE_VERCEL_DEPLOYMENT_ID?: string;
}
