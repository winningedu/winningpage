// 학습진단 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/diagnosis", diagnosis) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다(읽기: 리포트 목록과 단건, 본인 이름, 입결 대학, 학과, 전형 행, 컷. 쓰기: 이용권 확인, 소진, 제출).
// 인증이 라우트마다 달라(입결은 공개, 나머지는 로그인) 하위 앱이 각자 미들웨어를 건다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { publicFactory } from "#api/_lib/hono/factory.js";
import { diagnosisAccess } from "#api/_routes/diagnosis/access.js";
import { admissionCuts } from "#api/_routes/diagnosis/admission-cuts.js";
import { admissionDepartments } from "#api/_routes/diagnosis/admission-departments.js";
import { admissionTracks } from "#api/_routes/diagnosis/admission-tracks.js";
import { admissionUniversities } from "#api/_routes/diagnosis/admission-universities.js";
import { diagnosisConsume } from "#api/_routes/diagnosis/consume.js";
import { report } from "#api/_routes/diagnosis/report.js";
import { reports } from "#api/_routes/diagnosis/reports.js";
import { studentName } from "#api/_routes/diagnosis/student-name.js";
import { diagnosisSubmit } from "#api/_routes/diagnosis/submit.js";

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
