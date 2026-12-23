// Vercel 진입 함수. 본문은 apps/api/cron/growth-resume.ts 에 있다.

export const config = { runtime: "nodejs", maxDuration: 60 };

export { default } from "@winning/api/cron/growth-resume.js";
