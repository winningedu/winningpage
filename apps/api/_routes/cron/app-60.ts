// maxDuration 60초 크론 분배기. 진입 함수 api/cron-60.ts 가 이 앱의 fetch 를 내보낸다.

import { cronDispatcher } from "#api/_lib/hono/cron.js";
import growthResume from "#api/cron/growth-resume.js";
import cleanupAttachments from "#api/performance/cleanup-attachments.js";
import embedSessionVectors from "#api/performance/embed-session-vectors.js";

export const cron60 = cronDispatcher({
  "/api/cron/growth-resume": growthResume,
  "/api/performance/cleanup-attachments": cleanupAttachments,
  "/api/performance/embed-session-vectors": embedSessionVectors,
});
