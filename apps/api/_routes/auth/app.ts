// /api/auth 영역 앱(로그인, 발급 계정의 처음 로그인, 교사 비밀번호 재설정, 카카오 로그인). 루트 앱(apps/api/_routes/app.ts)이 .route("/api/auth", auth) 로 붙인다.

import { publicFactory } from "#api/_lib/hono/factory.js";
import { firstLogin } from "#api/_routes/auth/first-login.js";
import { kakao } from "#api/_routes/auth/kakao/app.js";
import { login } from "#api/_routes/auth/login.js";
import { teacherResetPassword } from "#api/_routes/auth/teacher-reset-password.js";

export const auth = publicFactory
  .createApp()
  .route("/kakao", kakao)
  .route("/login", login)
  .route("/first-login", firstLogin)
  .route("/teacher-reset-password", teacherResetPassword);
