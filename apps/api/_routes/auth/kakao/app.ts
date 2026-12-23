// /api/auth/kakao 하위 앱. 인증 없는 라우트와 로그인 사용자 라우트(status, unlink)가 섞여 있어 기본 팩토리를 쓴다.
// 인증 영역 앱(apps/api/_routes/auth/app.ts)이 .route("/kakao", kakao) 로 붙인다.

import { baseFactory } from "#api/_lib/hono/factory.js";
import { callback } from "#api/_routes/auth/kakao/callback.js";
import { linkLogin } from "#api/_routes/auth/kakao/link-login.js";
import { pending } from "#api/_routes/auth/kakao/pending.js";
import { session } from "#api/_routes/auth/kakao/session.js";
import { signup } from "#api/_routes/auth/kakao/signup.js";
import { start } from "#api/_routes/auth/kakao/start.js";
import { status } from "#api/_routes/auth/kakao/status.js";
import { unlink } from "#api/_routes/auth/kakao/unlink.js";
import { unlinkWebhook } from "#api/_routes/auth/kakao/unlink-webhook.js";

export const kakao = baseFactory
  .createApp()
  .route("/callback", callback)
  .route("/link-login", linkLogin)
  .route("/pending", pending)
  .route("/session", session)
  .route("/signup", signup)
  .route("/start", start)
  .route("/status", status)
  .route("/unlink", unlink)
  .route("/unlink-webhook", unlinkWebhook);
