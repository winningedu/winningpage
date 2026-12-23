// 성장설계 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/growth", growth) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. 옮긴 경로는 vercel.json 에서 /api/app(collect, report 는 /api/app-60)으로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { userFactory } from "#api/_lib/hono/factory.js";
import { collect } from "#api/_routes/growth/collect.js";
import { manualActivity } from "#api/_routes/growth/manual-activity.js";
import { parentChild } from "#api/_routes/growth/parent-child.js";
import { planItem } from "#api/_routes/growth/plan/item.js";
import { plan } from "#api/_routes/growth/plan.js";
import { report } from "#api/_routes/growth/report.js";
import { reports } from "#api/_routes/growth/reports.js";
import { survey } from "#api/_routes/growth/survey.js";
import { surveySearch } from "#api/_routes/growth/survey-search.js";

export const growth = userFactory
  .createApp()
  .route("/collect", collect)
  .route("/manual-activity", manualActivity)
  .route("/parent-child", parentChild)
  .route("/plan", plan)
  .route("/plan/item", planItem)
  .route("/report", report)
  .route("/reports", reports)
  .route("/survey", survey)
  .route("/survey-search", surveySearch);
