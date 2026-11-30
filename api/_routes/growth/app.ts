// 성장설계 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/growth", growth) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. 옮긴 경로는 vercel.json 에서 /api/app(collect, report 는 /api/app-60)으로 보낸다(api/_routes/app.test.ts 가 본다).

import { userFactory } from "../../_lib/hono/factory.js";
import { collect } from "./collect.js";
import { manualActivity } from "./manual-activity.js";
import { parentChild } from "./parent-child.js";
import { planItem } from "./plan/item.js";
import { plan } from "./plan.js";
import { report } from "./report.js";
import { reports } from "./reports.js";
import { survey } from "./survey.js";
import { surveySearch } from "./survey-search.js";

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
