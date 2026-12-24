import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.base.ts";

// jsdom 은 테스트 파일마다 가짜 브라우저를 새로 띄워 파일당 약 0.7초가 든다
// (2026-11-10 CI 실측: 전체 누적 시간의 54%가 jsdom 준비였다).
// 화면을 그리는 테스트(.test.tsx)만 jsdom 으로 돌리고, 순수 로직 테스트
// (.test.ts, .test.mjs)는 node 환경으로 돌린다.
// .test.ts 인데 window 나 sessionStorage 가 필요한 파일은 맨 위에
// `// @vitest-environment jsdom` 한 줄을 둔다.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      name: "node",
      environment: "node",
      include: ["**/*.test.ts", "**/*.test.mjs"],
    },
  }),
);
