// Vercel 진입 함수. 본문은 apps/api/performance/embed-session-vectors.ts 에 있다.

export const config = { runtime: "nodejs", maxDuration: 60 };

export { default } from "@winning/api/performance/embed-session-vectors.js";
