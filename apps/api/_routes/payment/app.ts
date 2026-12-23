// 결제 영역 앱(카드 환불 완료, 토스 웹훅, 결제 승인, 수강신청 요청). 루트 앱(apps/api/_routes/app.ts)이 .route("/api", payment) 로 붙인다.
// 경로 앞에 영역 이름이 없는 루트 단일 라우트라 하위 앱마다 전체 경로(/api 뒤)로 잇는다. vercel.json 이 이 경로들을 /api/app 으로 보낸다(apps/api/_routes/app.test.ts 가 본다).
// 토스 승인(60초)과 주문 재조회(60초)가 이어질 수 있어 시간 한도가 있는 app-30, app-60 이 아니라 /api/app 이다.

import { publicFactory } from "#api/_lib/hono/factory.js";
import { completeRefund } from "#api/_routes/payment/complete-refund.js";
import { confirmPayment } from "#api/_routes/payment/confirm-payment.js";
import { requestEnrollment } from "#api/_routes/payment/request-enrollment.js";
import { tossWebhook } from "#api/_routes/payment/toss-webhook.js";

export const payment = publicFactory
  .createApp()
  .route("/complete-refund", completeRefund)
  .route("/confirm-payment", confirmPayment)
  .route("/request-enrollment", requestEnrollment)
  .route("/toss-webhook", tossWebhook);
