// 온라인문의 게시판 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/qna", qna) 로 붙인다.
// 목록과 상세 읽기는 로그인 없이 열리고(토큰이 있으면 본인 글을 알아본다), 쓰기와 첨부는 로그인 회원이다.
// vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { baseFactory } from "#api/_lib/hono/factory.js";
import { attachments } from "#api/_routes/qna/attachments.js";
import { posts } from "#api/_routes/qna/posts.js";
import { uploads, uploadUrl } from "#api/_routes/qna/uploads.js";

export const qna = baseFactory
  .createApp()
  .route("/attachments", attachments)
  .route("/posts", posts)
  .route("/upload-url", uploadUrl)
  .route("/uploads", uploads);
