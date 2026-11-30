// 학습진단 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/diagnosis", diagnosis) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { userFactory } from "../../_lib/hono/factory.js";
import { diagnosisAccess } from "./access.js";
import { diagnosisConsume } from "./consume.js";
import { diagnosisSubmit } from "./submit.js";

export const diagnosis = userFactory
  .createApp()
  .route("/access", diagnosisAccess)
  .route("/consume", diagnosisConsume)
  .route("/submit", diagnosisSubmit);
