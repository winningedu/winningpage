// Vercel 진입 함수. 본문은 apps/api/cron/monthly-report.ts 에 있다.

export const config = { runtime: "nodejs", maxDuration: 300 };

export { default } from "@winning/api/cron/monthly-report.js";
