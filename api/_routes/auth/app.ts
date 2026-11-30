// /api/auth 영역 앱. 소유자가 api/_routes/app.ts 에서 /api/auth 로 붙인다.

import { publicFactory } from "../../_lib/hono/factory.js";
import { login } from "./login.js";
import { teacherResetPassword } from "./teacher-reset-password.js";

export const authApp = publicFactory
  .createApp()
  .route("/login", login)
  .route("/teacher-reset-password", teacherResetPassword);
