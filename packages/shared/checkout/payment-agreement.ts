// 결제 약관 동의 이력 계약. GET /api/checkout/payment-agreement 의 응답 스키마.
// 결제 화면 약관 3종(refund_notice, payment_terms, payment_consent)에 모두 동의한 적이 있으면 true 다. 하나라도 빠지면 false 다.

import { z } from "zod";

export const paymentAgreementResponse = z.looseObject({
  agreed: z.boolean(),
});
