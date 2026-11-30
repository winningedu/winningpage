// 콘솔 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/console", consoleApp) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { consoleFactory } from "../../_lib/hono/factory.js";
import { classesCapacity } from "./classes/capacity.js";
import { classesDelete } from "./classes/delete.js";
import { classes } from "./classes.js";
import { enrollmentExport } from "./enrollment/export.js";
import { enrollmentSummary } from "./enrollment/summary.js";
import { enrollmentRequestsCount } from "./enrollment-requests/count.js";
import { enrollmentRequestsDecide } from "./enrollment-requests/decide.js";
import { enrollmentRequests } from "./enrollment-requests.js";
import { graduates } from "./graduates.js";
import { groupsDelete } from "./groups/delete.js";
import { groups } from "./groups.js";
import { me } from "./me.js";
import { schoolYearRolloverPreview } from "./school-year/rollover/preview.js";
import { schoolYearRollover } from "./school-year/rollover.js";

export const consoleApp = consoleFactory
  .createApp()
  .route("/classes", classes)
  .route("/classes/capacity", classesCapacity)
  .route("/classes/delete", classesDelete)
  .route("/enrollment/export", enrollmentExport)
  .route("/enrollment/summary", enrollmentSummary)
  .route("/enrollment-requests", enrollmentRequests)
  .route("/enrollment-requests/count", enrollmentRequestsCount)
  .route("/enrollment-requests/decide", enrollmentRequestsDecide)
  .route("/graduates", graduates)
  .route("/groups", groups)
  .route("/groups/delete", groupsDelete)
  .route("/me", me)
  .route("/school-year/rollover", schoolYearRollover)
  .route("/school-year/rollover/preview", schoolYearRolloverPreview);
