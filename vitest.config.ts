import { defineConfig } from "vitest/config";

// 패키지마다 자기 vitest.config.ts 를 두고 루트는 모아 돌린다
// (https://vitest.dev/guide/projects). 패키지 설정은 vitest.node.ts 와
// vitest.dom.ts 를 extends 로 물려받는다. 아직 패키지가 아닌 폴더(tests, scripts,
// supabase, e2e)는 아래 두 프로젝트가 돌린다.
const PACKAGE_DIRS = [
  "apps/web",
  "apps/api",
  "packages/shared",
  "packages/core",
];
const OUTSIDE_PACKAGES = [
  ...PACKAGE_DIRS.map((dir) => `${dir}/**`),
  // Playwright 러너(e2e/, playwright.config.ts)다. *.spec.ts 기본 패턴이
  // 겹쳐서 Vitest가 함께 주워가면 "test.describe() 여기서 호출 못 함" 에러로
  // 죽는다(두 러너의 test.describe 구현이 다르다).
  // 픽스처 순수 함수의 단위 테스트(e2e/fixtures/*.test.ts)는 Vitest 대상이다.
  "e2e/**/*.spec.ts",
];

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
    },
    projects: [
      ...PACKAGE_DIRS,
      {
        extends: "./vitest.node.ts",
        test: { name: "node", exclude: OUTSIDE_PACKAGES },
      },
      {
        extends: "./vitest.dom.ts",
        test: { name: "dom", exclude: OUTSIDE_PACKAGES },
      },
    ],
  },
});
