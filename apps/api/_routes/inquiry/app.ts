// 심화탐구 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/inquiry", inquiry) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app(60초 한도는 /api/app-60) 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { userFactory } from "#api/_lib/hono/factory.js";
import { assets } from "#api/_routes/inquiry/assets.js";
import { evaluateReport } from "#api/_routes/inquiry/evaluate-report.js";
import { finalize } from "#api/_routes/inquiry/finalize.js";
import { planReport } from "#api/_routes/inquiry/plan-report.js";
import { recommendTopics } from "#api/_routes/inquiry/recommend-topics.js";
import { reports } from "#api/_routes/inquiry/reports.js";
import { session } from "#api/_routes/inquiry/session.js";
import { submission } from "#api/_routes/inquiry/submission.js";

export const inquiry = userFactory
  .createApp()
  .route("/assets", assets)
  .route("/evaluate-report", evaluateReport)
  .route("/finalize", finalize)
  .route("/plan-report", planReport)
  .route("/recommend-topics", recommendTopics)
  .route("/reports", reports)
  .route("/session", session)
  .route("/submission", submission);
