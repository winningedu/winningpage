// 마이페이지 영역 앱(본인 프로필, 연결코드, 소속, 학부모 연결, 자녀 목록). 루트 앱(api/_routes/app.ts)이 .route("/api/mypage", mypage) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. vercel.json 이 /api/mypage 아래 경로를 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { userFactory } from "../../_lib/hono/factory.js";
import { profile } from "./profile.js";

export const mypage = userFactory.createApp().route("/profile", profile);
