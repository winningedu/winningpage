// 심화탐구 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/inquiry", inquiry) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { userFactory } from "../../_lib/hono/factory.js";
import { assets } from "./assets.js";
import { finalize } from "./finalize.js";
import { reports } from "./reports.js";
import { session } from "./session.js";
import { submission } from "./submission.js";

export const inquiry = userFactory
  .createApp()
  .route("/assets", assets)
  .route("/finalize", finalize)
  .route("/reports", reports)
  .route("/session", session)
  .route("/submission", submission);
