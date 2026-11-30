// 콘솔 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/console", consoleApp) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { consoleFactory } from "../../_lib/hono/factory.js";
import { admissionCoaching } from "./admission-coaching.js";
import { counselStatus } from "./counsel-status.js";
import { dashboard } from "./dashboard.js";
import { me } from "./me.js";
import { serviceStatus } from "./service-status.js";
import { studentsDetail } from "./students/detail.js";
import { studentsEnrollment } from "./students/enrollment.js";
import { studentsEnrollmentHistory } from "./students/enrollment-history.js";
import { studentsFlag } from "./students/flag.js";
import { studentsHistory } from "./students/history.js";
import { students } from "./students.js";

export const consoleApp = consoleFactory
  .createApp()
  .route("/me", me)
  .route("/counsel-status", counselStatus)
  .route("/students/flag", studentsFlag)
  .route("/students/enrollment-history", studentsEnrollmentHistory)
  .route("/students/detail", studentsDetail)
  .route("/students/history", studentsHistory)
  .route("/students/enrollment", studentsEnrollment)
  .route("/dashboard", dashboard)
  .route("/service-status", serviceStatus)
  .route("/admission-coaching", admissionCoaching)
  .route("/students", students);
