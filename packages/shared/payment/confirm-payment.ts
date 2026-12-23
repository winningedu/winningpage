// 결제 승인 계약. POST /api/confirm-payment 의 요청, 응답 스키마와 problem code.
// 결제창이 돌려준 paymentKey, orderId, amount 를 서버가 토스 승인 API 로 확정한다. 금액은 서버가 만든 주문의 값이 정본이고 요청 amount 는 검증용이다.
// 응답 200 은 토스 승인(또는 조회) 응답 그대로에 access(이용 권한 부여 결과)를 얹은 것이다. 이미 승인된 주문의 재요청은 alreadyConfirmed 가 true 다.
// 오류는 problem 이다. 주문 상태는 orderStatus, 토스 상태는 tossStatus, 토스 오류 코드는 tossCode 확장 멤버로 싣는다(problem 의 status 는 HTTP 상태 자리다).

import { z } from "zod";
import { CHECKOUT_CODE } from "#shared/checkout/codes.js";

export const CONFIRM_PAYMENT_CODE = {
  MISSING_PARAMS: "MISSING_PARAMS",
  TOSS_SECRET_MISSING: "TOSS_SECRET_MISSING",
  ORDER_NOT_APPROVED: "ORDER_NOT_APPROVED",
  PAYER_MISMATCH: "PAYER_MISMATCH",
  PARENT_LINK_REMOVED: "PARENT_LINK_REMOVED",
  STUDENT_AGE_NOT_ELIGIBLE: CHECKOUT_CODE.STUDENT_AGE_NOT_ELIGIBLE,
  ORDER_REFUNDED: "ORDER_REFUNDED",
  ORDER_ALREADY_PROCESSED: "ORDER_ALREADY_PROCESSED",
  AMOUNT_MISMATCH: "AMOUNT_MISMATCH",
  PAYMENT_CHECK_FAILED: "PAYMENT_CHECK_FAILED",
  COUPON_INVALID: "COUPON_INVALID",
  TOSS_CONFIRM_FAILED: "TOSS_CONFIRM_FAILED",
  PAYMENT_RECORD_FAILED: "PAYMENT_RECORD_FAILED",
} as const;

// 누락 검사(빈 값, 0)는 이전과 같은 문구로 라우트가 한다(MISSING_PARAMS). amount 는 브라우저가 주소창 값(문자열)을 그대로 보낸다.
export const confirmPaymentBody = z.object({
  paymentKey: z.string().optional(),
  orderId: z.string().optional(),
  amount: z.union([z.string(), z.number()]).optional(),
});

const cardInfo = z.looseObject({
  cardType: z.string().optional(),
  issuerCode: z.string().optional(),
  number: z.string().optional(),
  installmentPlanMonths: z.number().optional(),
  approveNo: z.string().optional(),
});

const virtualAccountInfo = z.looseObject({
  customerName: z.string().optional(),
  dueDate: z.string().optional(),
  bank: z.string().optional(),
  bankCode: z.string().optional(),
  accountNumber: z.string().optional(),
  refundReceiveAccount: z
    .looseObject({
      bank: z.string().optional(),
      accountNumber: z.string().optional(),
      holderName: z.string().optional(),
    })
    .nullable()
    .optional(),
});

const cashReceiptInfo = z.looseObject({
  type: z.string().optional(),
  issueNumber: z.string().optional(),
  receiptUrl: z.string().optional(),
});

// 이용 권한 부여 결과. 부여를 시도하지 않았거나 실패하면 ok 가 false 이고 error 에 이유(order_has_no_user, not_order_owner, waiting_deposit 등)가 실린다.
const accessResult = z.looseObject({
  ok: z.boolean().optional(),
  granted: z.array(z.string()).optional(),
  skipped: z.array(z.unknown()).optional(),
  error: z.string().nullable().optional(),
});

export const confirmPaymentResponse = z.looseObject({
  orderId: z.string().optional(),
  status: z.string().optional(),
  method: z.string().nullable().optional(),
  approvedAt: z.string().nullable().optional(),
  requestedAt: z.string().optional(),
  totalAmount: z.number().optional(),
  vat: z.number().optional(),
  card: cardInfo.nullable().optional(),
  virtualAccount: virtualAccountInfo.nullable().optional(),
  easyPay: z
    .looseObject({ provider: z.string().optional() })
    .nullable()
    .optional(),
  cashReceipt: cashReceiptInfo.nullable().optional(),
  alreadyConfirmed: z.boolean().optional(),
  access: accessResult,
});
