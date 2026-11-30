// 콘솔 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/console", consoleApp) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { consoleFactory } from "../../_lib/hono/factory.js";
import { assignPool } from "./assign-pool.js";
import { changePassword } from "./change-password.js";
import { firstPassword } from "./first-password.js";
import { me } from "./me.js";
import { orgInfoConfirm } from "./org-info/confirm.js";
import { orgInfo } from "./org-info.js";
import { proxyEnd } from "./proxy/end.js";
import { proxyStart } from "./proxy/start.js";
import { proxyTenants } from "./proxy/tenants.js";
import { schoolYearStatus } from "./school-year.js";

export const consoleApp = consoleFactory
  .createApp()
  .route("/assign-pool", assignPool)
  .route("/change-password", changePassword)
  .route("/first-password", firstPassword)
  .route("/me", me)
  .route("/org-info", orgInfo)
  .route("/org-info/confirm", orgInfoConfirm)
  .route("/proxy/end", proxyEnd)
  .route("/proxy/start", proxyStart)
  .route("/proxy/tenants", proxyTenants)
  .route("/school-year", schoolYearStatus);
