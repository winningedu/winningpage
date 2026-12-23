// Vercel 진입 함수. 본문은 apps/api/cron/inquiry-archive.ts 에 있다.

export const config = { runtime: "nodejs" };

export { default } from "@winning/api/cron/inquiry-archive.js";
