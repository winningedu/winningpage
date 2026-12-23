// 마이페이지 영역 앱(본인 프로필, 연결코드, 소속, 학부모 연결, 자녀 목록). 루트 앱(apps/api/_routes/app.ts)이 .route("/api/mypage", mypage) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. vercel.json 이 /api/mypage 아래 경로를 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { userFactory } from "#api/_lib/hono/factory.js";
import { approvedParentLink } from "#api/_routes/mypage/approved-parent-link.js";
import { bundleItems } from "#api/_routes/mypage/bundle-items.js";
import { children } from "#api/_routes/mypage/children.js";
import { headerProfile } from "#api/_routes/mypage/header-profile.js";
import { linkCode } from "#api/_routes/mypage/link-code.js";
import { orderItems } from "#api/_routes/mypage/order-items.js";
import { orders } from "#api/_routes/mypage/orders.js";
import { parentLink } from "#api/_routes/mypage/parent-link.js";
import { pendingOrderCount } from "#api/_routes/mypage/pending-order-count.js";
import { pendingOrders } from "#api/_routes/mypage/pending-orders.js";
import { profile } from "#api/_routes/mypage/profile.js";
import { programEntry } from "#api/_routes/mypage/program-entry.js";
import { refundAccount } from "#api/_routes/mypage/refund-account.js";
import { refundQuote } from "#api/_routes/mypage/refund-quote.js";
import { refundReapply } from "#api/_routes/mypage/refund-reapply.js";
import { refundRequest } from "#api/_routes/mypage/refund-request.js";
import { refundResponse } from "#api/_routes/mypage/refund-response.js";
import { serviceCoupons } from "#api/_routes/mypage/service-coupons.js";
import { serviceGrants } from "#api/_routes/mypage/service-grants.js";
import { studentParent } from "#api/_routes/mypage/student-parent.js";
import { tenant } from "#api/_routes/mypage/tenant.js";

export const mypage = userFactory
  .createApp()
  .route("/approved-parent-link", approvedParentLink)
  .route("/bundle-items", bundleItems)
  .route("/children", children)
  .route("/header-profile", headerProfile)
  .route("/link-code", linkCode)
  .route("/order-items", orderItems)
  .route("/orders", orders)
  .route("/parent-link", parentLink)
  .route("/pending-order-count", pendingOrderCount)
  .route("/pending-orders", pendingOrders)
  .route("/profile", profile)
  .route("/program-entry", programEntry)
  .route("/refund-quote", refundQuote)
  .route("/refund-request", refundRequest)
  .route("/refund-response", refundResponse)
  .route("/refund-account", refundAccount)
  .route("/refund-reapply", refundReapply)
  .route("/service-coupons", serviceCoupons)
  .route("/service-grants", serviceGrants)
  .route("/student-parent", studentParent)
  .route("/tenant", tenant);
