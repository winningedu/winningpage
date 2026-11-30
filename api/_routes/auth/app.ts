// /api/auth 영역 앱(로그인, 교사 비밀번호 재설정). 루트 앱(api/_routes/app.ts)이 .route("/api/auth", auth) 로 붙인다.

import { publicFactory } from "../../_lib/hono/factory.js";
import { login } from "./login.js";
import { teacherResetPassword } from "./teacher-reset-password.js";

export const auth = publicFactory
  .createApp()
  .route("/login", login)
  .route("/teacher-reset-password", teacherResetPassword);
