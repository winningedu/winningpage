// Vercel 진입 함수. 본문은 apps/api/performance/cleanup-attachments.ts 에 있다.

export const config = { runtime: "nodejs", maxDuration: 60 };

export { default } from "@winning/api/performance/cleanup-attachments.js";
