// 결제 화면 영역 앱(주문 조회, 쿠폰, 약관 동의, 수락과 반려). 루트 앱(api/_routes/app.ts)이 .route("/api/checkout", checkout) 로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. vercel.json 이 /api/checkout 아래 경로를 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { userFactory } from "../../_lib/hono/factory.js";
import { agreePaymentTerms } from "./agree-payment-terms.js";
import { consentEnrollment } from "./consent-enrollment.js";
import { couponByCode } from "./coupon-by-code.js";
import { checkoutOrder } from "./order.js";
import { orderContract } from "./order-contract.js";
import { parentCreateEnrollment } from "./parent-create-enrollment.js";
import { paymentAgreement } from "./payment-agreement.js";
import { purchasedProducts } from "./purchased-products.js";
import { respondEnrollment } from "./respond-enrollment.js";
import { selfPurchase } from "./self-purchase.js";
import { usableCoupons } from "./usable-coupons.js";

export const checkout = userFactory
  .createApp()
  .route("/agree-payment-terms", agreePaymentTerms)
  .route("/consent-enrollment", consentEnrollment)
  .route("/coupon-by-code", couponByCode)
  .route("/order", checkoutOrder)
  .route("/order-contract", orderContract)
  .route("/parent-create-enrollment", parentCreateEnrollment)
  .route("/payment-agreement", paymentAgreement)
  .route("/purchased-products", purchasedProducts)
  .route("/respond-enrollment", respondEnrollment)
  .route("/self-purchase", selfPurchase)
  .route("/usable-coupons", usableCoupons);
