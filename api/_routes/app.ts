// 서비스 루트 Hono 앱. 진입 함수 api/app.ts, app-30.ts, app-60.ts 가 이 앱의 fetch 를 내보낸다.
// 공통 층(원문 경로 검사, 요청 로그, JSON charset, notFound, onError)은 createRootApp 이 걸고, 영역 앱은 .route() 로 붙인다.

import { createRootApp } from "../_lib/hono/root.js";
import { account } from "./account/app.js";
import { admin } from "./admin/app.js";
import { admission } from "./admission/app.js";
import { apply } from "./apply/app.js";
import { auth } from "./auth/app.js";
import { board } from "./board/app.js";
import { checkout } from "./checkout/app.js";
import { consoleApp } from "./console/app.js";
import { diagnosis } from "./diagnosis/app.js";
import { enrollment } from "./enrollment/app.js";
import { goal } from "./goal/app.js";
import { growth } from "./growth/app.js";
import { inquiry } from "./inquiry/app.js";
import { mypage } from "./mypage/app.js";
import { payment } from "./payment/app.js";
import { performance } from "./performance/app.js";
import { qna } from "./qna/app.js";
import { selfeval } from "./selfeval/app.js";
import { signup } from "./signup/app.js";
import { site } from "./site/app.js";
import { studentProfile } from "./student-profile/app.js";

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
  .route("/api/qna", qna)
  .route("/api/selfeval", selfeval)
  .route("/api/signup", signup)
  .route("/api/site", site)
  .route("/api/student-profile", studentProfile);
