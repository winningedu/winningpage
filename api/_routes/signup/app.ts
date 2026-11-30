// 가입 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/signup", signup) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. 인증이 있는 라우트와 없는 라우트가 섞여 있어 기본 팩토리를 쓴다.

import { baseFactory } from "../../_lib/hono/factory.js";
import { completeProfile } from "./complete-profile.js";
import { emailState } from "./email-state.js";
import { profileStatus } from "./profile-status.js";
import { schoolStudent } from "./school-student.js";
import { tenantLookup } from "./tenant-lookup.js";

export const signup = baseFactory
  .createApp()
  .route("/complete-profile", completeProfile)
  .route("/email-state", emailState)
  .route("/profile-status", profileStatus)
  .route("/school-student", schoolStudent)
  .route("/tenant-lookup", tenantLookup);
