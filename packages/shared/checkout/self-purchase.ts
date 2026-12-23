// 학생 본인 결제 가능 여부 계약. GET /api/checkout/self-purchase 의 응답 스키마.
// 로그인한 학생이 만 14세 이상(생일 당일부터, 학생 시간대의 오늘)이면 true 다. 정본 판정은 주문 생성(fn_request_enrollment)과 결제 승인이 다시 한다.

import { z } from "zod";

export const selfPurchaseResponse = z.looseObject({ eligible: z.boolean() });
