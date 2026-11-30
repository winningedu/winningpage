// 학습진단 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/diagnosis", diagnosis) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다(읽기: 리포트 목록과 단건, 본인 이름, 입결 대학, 학과, 전형 행, 컷. 쓰기: 이용권 확인, 소진, 제출).
// 인증이 라우트마다 달라(입결은 공개, 나머지는 로그인) 하위 앱이 각자 미들웨어를 건다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { publicFactory } from "../../_lib/hono/factory.js";
import { diagnosisAccess } from "./access.js";
import { admissionCuts } from "./admission-cuts.js";
import { admissionDepartments } from "./admission-departments.js";
import { admissionTracks } from "./admission-tracks.js";
import { admissionUniversities } from "./admission-universities.js";
import { diagnosisConsume } from "./consume.js";
import { report } from "./report.js";
import { reports } from "./reports.js";
import { studentName } from "./student-name.js";
import { diagnosisSubmit } from "./submit.js";

export const diagnosis = publicFactory
  .createApp()
  .route("/access", diagnosisAccess)
  .route("/admission-cuts", admissionCuts)
  .route("/admission-departments", admissionDepartments)
  .route("/admission-tracks", admissionTracks)
  .route("/admission-universities", admissionUniversities)
  .route("/consume", diagnosisConsume)
  .route("/report", report)
  .route("/reports", reports)
  .route("/student-name", studentName)
  .route("/submit", diagnosisSubmit);
