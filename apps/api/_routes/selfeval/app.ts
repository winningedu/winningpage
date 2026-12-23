// 자기평가서 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/selfeval", selfeval) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { userFactory } from "#api/_lib/hono/factory.js";
import { analyze } from "#api/_routes/selfeval/analyze.js";
import { finalize } from "#api/_routes/selfeval/finalize.js";
import { manualLogs } from "#api/_routes/selfeval/manual-logs.js";
import { pickRecords } from "#api/_routes/selfeval/pick-records.js";
import { report } from "#api/_routes/selfeval/report.js";
import { reports } from "#api/_routes/selfeval/reports.js";
import { session } from "#api/_routes/selfeval/session.js";
import { verify } from "#api/_routes/selfeval/verify.js";
import { write } from "#api/_routes/selfeval/write.js";

export const selfeval = userFactory
  .createApp()
  .route("/analyze", analyze)
  .route("/finalize", finalize)
  .route("/manual-logs", manualLogs)
  .route("/pick-records", pickRecords)
  .route("/report", report)
  .route("/reports", reports)
  .route("/session", session)
  .route("/verify", verify)
  .route("/write", write);
