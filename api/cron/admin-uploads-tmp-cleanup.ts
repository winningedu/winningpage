// Vercel 진입 함수. 본문은 apps/api/cron/admin-uploads-tmp-cleanup.ts 에 있다.

export const config = { runtime: "nodejs" };

export { default } from "@winning/api/cron/admin-uploads-tmp-cleanup.js";
