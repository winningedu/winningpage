// Vercel 진입 함수. 본문은 apps/api/cron/consult-logs-retention.ts 에 있다.

export const config = { runtime: "nodejs" };

export { default } from "@winning/api/cron/consult-logs-retention.js";
