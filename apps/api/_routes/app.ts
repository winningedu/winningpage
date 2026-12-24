// 서비스 루트 Hono 앱. 진입 함수 api/app.ts, app-30.ts, app-60.ts 가 이 앱의 fetch 를 내보낸다.
// 공통 층(원문 경로 검사, 요청 로그, JSON charset, notFound, onError)은 createRootApp 이 걸고, 영역 앱은 .route() 로 붙인다.

import { createRootApp } from "#api/_lib/hono/root.js";
import { account } from "#api/_routes/account/app.js";
import { admin } from "#api/_routes/admin/app.js";
import { admission } from "#api/_routes/admission/app.js";
import { apply } from "#api/_routes/apply/app.js";
import { auth } from "#api/_routes/auth/app.js";
import { board } from "#api/_routes/board/app.js";
import { checkout } from "#api/_routes/checkout/app.js";
import { consoleApp } from "#api/_routes/console/app.js";
import { diagnosis } from "#api/_routes/diagnosis/app.js";
import { enrollment } from "#api/_routes/enrollment/app.js";
import { goal } from "#api/_routes/goal/app.js";
import { growth } from "#api/_routes/growth/app.js";
import { inquiry } from "#api/_routes/inquiry/app.js";
import { mypage } from "#api/_routes/mypage/app.js";
import { payment } from "#api/_routes/payment/app.js";
import { performance } from "#api/_routes/performance/app.js";
import { premium } from "#api/_routes/premium/app.js";
import { qna } from "#api/_routes/qna/app.js";
import { selfeval } from "#api/_routes/selfeval/app.js";
import { signup } from "#api/_routes/signup/app.js";
import { site } from "#api/_routes/site/app.js";
import { studentProfile } from "#api/_routes/student-profile/app.js";

export const app = createRootApp()
  .route("/api", account)
  .route("/api", apply)
  .route("/api", payment)
  .route("/api/admin", admin)
  .route("/api/admission", admission)
  .route("/api/auth", auth)
  .route("/api/board", board)
  .route("/api/checkout", checkout)
  .route("/api/console", consoleApp)
  .route("/api/diagnosis", diagnosis)
  .route("/api/enrollment", enrollment)
  .route("/api/goal", goal)
  .route("/api/growth", growth)
  .route("/api/inquiry", inquiry)
  .route("/api/mypage", mypage)
  .route("/api/performance", performance)
  .route("/api/premium", premium)
  .route("/api/qna", qna)
  .route("/api/selfeval", selfeval)
  .route("/api/signup", signup)
  .route("/api/site", site)
  .route("/api/student-profile", studentProfile);
