import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./apps/web/vite.config.js";

// 모든 Vitest 프로젝트의 공통 설정. vitest.node.ts 와 vitest.dom.ts 가 이 파일을 감싼다.
// vite.config.js의 resolve.alias("@/")와 plugins(react)를 그대로 물려받는다.
// alias를 두 곳에 따로 유지하면 어긋날 위험이 있어 mergeConfig로 단일 소스를 지킨다.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // supabase 클라이언트 모듈이 로드 시점에 URL/키를 요구한다. 단위 테스트는
      // 네트워크를 쓰지 않으므로(로컬 스택이 꺼져 있어도 전부 통과) .env.local이
      // 없는 CI에서도 모듈 로드가 죽지 않게 더미를 깔아 준다. 실값이 있으면 그대로 쓴다.
      env: {
        VITE_SUPABASE_URL:
          process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321",
        VITE_SUPABASE_PUBLISHABLE_KEY:
          process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
          "sb_publishable_vitest_dummy",
        // apps/web/src/config/site.ts가 모듈 로드 시점에 이 값을 요구한다(없으면 throw).
        // Header/SiteFooter 등 대다수 컴포넌트 테스트가 site.ts를 간접 import하므로
        // CI(.env.local 없음)에서도 기본값(winning)을 깔아 둔다. 사이트별 분기를
        // 검증하는 테스트는 vi.stubEnv로 개별 오버라이드한다.
        VITE_SITE: process.env.VITE_SITE ?? "winning",
        // 로컬 .env.local의 관리자 우회 스위치가 권한 가드 테스트를 건너뛰게 하지 않도록 끈다.
        VITE_ADMIN_BYPASS: "false",
        // 로컬 .env.local의 프리미엄 표시가 기본 사이트 테스트를 바꾸지 않게 끈다.
        VITE_PREMIUM_SITE: "",
      },
      // 전역 주입 대신 명시적 import(test/expect/describe from "vitest")를 쓴다.
      // 이 저장소의 다른 곳들도 암묵적 전역에 의존하지 않는 관례를 따른다.
      globals: false,
      setupFiles: [
        fileURLToPath(new URL("./vitest.setup.ts", import.meta.url)),
      ],
      css: false,
      exclude: ["**/node_modules/**"],
    },
  }),
);
