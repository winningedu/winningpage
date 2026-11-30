// 콘솔 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/console", consoleApp) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { consoleFactory } from "../../_lib/hono/factory.js";
import { coachingPrintLog } from "./coaching/print-log.js";
import { coachingReport } from "./coaching/report.js";
import { coachingService } from "./coaching/service.js";
import { coachingStudents } from "./coaching/students.js";
import { coaching } from "./coaching.js";
import { me } from "./me.js";
import { memosHide } from "./memos/hide.js";
import { memos } from "./memos.js";

export const consoleApp = consoleFactory
  .createApp()
  .route("/coaching/print-log", coachingPrintLog)
  .route("/coaching/students", coachingStudents)
  .route("/memos", memos)
  .route("/memos/hide", memosHide)
  .route("/coaching/report", coachingReport)
  .route("/coaching/service", coachingService)
  .route("/coaching", coaching)
  .route("/me", me);
