// maxDuration 300초 크론 분배기. 진입 함수 api/cron-300.ts 가 이 앱의 fetch 를 내보낸다.

import { cronDispatcher } from "#api/_lib/hono/cron.js";
import adminUploadsTmpCleanup from "#api/cron/admin-uploads-tmp-cleanup.js";
import aiTelemetryCleanup from "#api/cron/ai-telemetry-cleanup.js";
import b2bRetentionPurge from "#api/cron/b2b-retention-purge.js";
import consultLogsRetention from "#api/cron/consult-logs-retention.js";
import couponAfter30Days from "#api/cron/coupon-after-30-days.js";
import dailyReport from "#api/cron/daily-report.js";
import growthArchive from "#api/cron/growth-archive.js";
import inquiryArchive from "#api/cron/inquiry-archive.js";
import monthlyReport from "#api/cron/monthly-report.js";
import premiumEnding from "#api/cron/premium-ending.js";
import qnaCleanup from "#api/cron/qna-cleanup.js";
import selfevalArchive from "#api/cron/selfeval-archive.js";
import weeklyReport from "#api/cron/weekly-report.js";

export const cron300 = cronDispatcher({
  "/api/cron/admin-uploads-tmp-cleanup": adminUploadsTmpCleanup,
  "/api/cron/ai-telemetry-cleanup": aiTelemetryCleanup,
  "/api/cron/b2b-retention-purge": b2bRetentionPurge,
  "/api/cron/consult-logs-retention": consultLogsRetention,
  "/api/cron/coupon-after-30-days": couponAfter30Days,
  "/api/cron/daily-report": dailyReport,
  "/api/cron/growth-archive": growthArchive,
  "/api/cron/inquiry-archive": inquiryArchive,
  "/api/cron/monthly-report": monthlyReport,
  "/api/cron/premium-ending": premiumEnding,
  "/api/cron/qna-cleanup": qnaCleanup,
  "/api/cron/selfeval-archive": selfevalArchive,
  "/api/cron/weekly-report": weeklyReport,
});
