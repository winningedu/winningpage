// 프리미엄 회원 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/premium", premium) 로 붙인다.
// vercel.json 이 /api/premium 아래 경로를 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { userFactory } from "#api/_lib/hono/factory.js";
import { access } from "#api/_routes/premium/access.js";
import { children } from "#api/_routes/premium/children.js";
import { consultRequest } from "#api/_routes/premium/consult-request.js";
import { materials } from "#api/_routes/premium/materials.js";
import { myServices } from "#api/_routes/premium/my-services.js";
import { notifications } from "#api/_routes/premium/notifications.js";
import { overview } from "#api/_routes/premium/overview.js";
import { report } from "#api/_routes/premium/report.js";

export const premium = userFactory
  .createApp()
  .route("/access", access)
  .route("/consult-request", consultRequest)
  .route("/children", children)
  .route("/materials", materials)
  .route("/my-services", myServices)
  .route("/notifications", notifications)
  .route("/overview", overview)
  .route("/report", report);
