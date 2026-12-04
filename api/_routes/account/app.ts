// 계정 영역 앱(로그인 전후의 휴대폰 인증, 본인인증, 계정 찾기, 세션 확인, 탈퇴 등). 루트 앱(api/_routes/app.ts)이 .route("/api", account) 로 붙인다.
// 경로 앞에 영역 이름이 없는 루트 단일 라우트라 하위 앱마다 전체 경로(/api 뒤)로 잇는다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { publicFactory } from "../../_lib/hono/factory.js";
import { changePhone } from "./change-phone.js";
import { checkServiceAccess } from "./check-service-access.js";
import { createServiceTicket } from "./create-service-ticket.js";
import { deleteAccount } from "./delete-account.js";
import { findAccountByPhone } from "./find-account-by-phone.js";
import { lookupChild } from "./lookup-child.js";
import { niceIdentityCallback } from "./nice-identity-callback.js";
import { niceIdentityResult } from "./nice-identity-result.js";
import { niceIdentityStart } from "./nice-identity-start.js";
import { resetPasswordByPhone } from "./reset-password-by-phone.js";
import { sendPhoneCode } from "./send-phone-code.js";
import { sessionCheck } from "./session-check.js";
import { signupWelcome } from "./signup-welcome.js";
import { verifyPhoneCode } from "./verify-phone-code.js";

export const account = publicFactory
  .createApp()
  .route("/change-phone", changePhone)
  .route("/check-service-access", checkServiceAccess)
  .route("/create-service-ticket", createServiceTicket)
  .route("/delete-account", deleteAccount)
  .route("/find-account-by-phone", findAccountByPhone)
  .route("/lookup-child", lookupChild)
  .route("/nice-identity-callback", niceIdentityCallback)
  .route("/nice-identity-result", niceIdentityResult)
  .route("/nice-identity-start", niceIdentityStart)
  .route("/reset-password-by-phone", resetPasswordByPhone)
  .route("/send-phone-code", sendPhoneCode)
  .route("/session-check", sessionCheck)
  .route("/signup-welcome", signupWelcome)
  .route("/verify-phone-code", verifyPhoneCode);
