// Vercel 진입 함수. 본문은 apps/api/cron/coupon-after-30-days.ts 에 있다.

export const config = { runtime: "nodejs" };

export { default } from "@winning/api/cron/coupon-after-30-days.js";
