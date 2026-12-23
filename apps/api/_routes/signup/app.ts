// 가입 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/signup", signup) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. 인증이 있는 라우트와 없는 라우트가 섞여 있어 기본 팩토리를 쓴다.

import { baseFactory } from "#api/_lib/hono/factory.js";
import { completeProfile } from "#api/_routes/signup/complete-profile.js";
import { emailState } from "#api/_routes/signup/email-state.js";
import { profileStatus } from "#api/_routes/signup/profile-status.js";
import { schoolStudent } from "#api/_routes/signup/school-student.js";
import { tenantLookup } from "#api/_routes/signup/tenant-lookup.js";

export const signup = baseFactory
  .createApp()
  .route("/complete-profile", completeProfile)
  .route("/email-state", emailState)
  .route("/profile-status", profileStatus)
  .route("/school-student", schoolStudent)
  .route("/tenant-lookup", tenantLookup);
