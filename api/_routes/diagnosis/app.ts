// 학습진단 영역 앱(읽기 라우트: 리포트 목록과 단건, 입결 대학, 학과, 전형 행, 컷). 루트 앱(api/_routes/app.ts)이 .route("/api/diagnosis", diagnosis) 로 붙인다.
// 인증이 라우트마다 달라(리포트는 로그인, 입결은 공개) 하위 앱이 각자 미들웨어를 건다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { publicFactory } from "../../_lib/hono/factory.js";
import { admissionCuts } from "./admission-cuts.js";
import { admissionDepartments } from "./admission-departments.js";
import { admissionTracks } from "./admission-tracks.js";
import { admissionUniversities } from "./admission-universities.js";
import { report } from "./report.js";
import { reports } from "./reports.js";
import { studentName } from "./student-name.js";

export const diagnosis = publicFactory
  .createApp()
  .route("/admission-cuts", admissionCuts)
  .route("/admission-departments", admissionDepartments)
  .route("/admission-tracks", admissionTracks)
  .route("/admission-universities", admissionUniversities)
  .route("/report", report)
  .route("/reports", reports)
  .route("/student-name", studentName);
