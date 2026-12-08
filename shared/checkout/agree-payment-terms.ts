// 결제 약관 동의 기록 계약. POST /api/checkout/agree-payment-terms 의 응답 스키마.
// 활성 약관 3종(refund_notice, payment_terms, payment_consent)을 본인이 동의한 것으로 기록한다. 요청 본문은 없다.

import { z } from "zod";

export const agreePaymentTermsResponse = z.looseObject({
  agreed: z.literal(true),
});
