// 학생 공용 프로필 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/student-profile", studentProfile) 로 붙인다.
// 성장설계, 심화탐구, 자기평가가 함께 쓴다. vercel.json 이 이 경로들을 /api/app 으로 보낸다.

import { baseFactory } from "../../_lib/hono/factory.js";
import { name } from "./name.js";
import { profile } from "./profile.js";
import { promote } from "./promote.js";

export const studentProfile = baseFactory
  .createApp()
  .route("/", profile)
  .route("/name", name)
  .route("/promote", promote);
