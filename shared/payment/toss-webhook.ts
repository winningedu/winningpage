// 토스 웹훅 계약. POST /api/toss-webhook 의 요청, 응답 스키마와 problem code.
// 토스는 상태 코드만 읽는다. 영구 오류(재시도해도 같은 결과)는 200 ignored 로 닫아 재시도 폭주를 막고, 일시 오류와 설정 누락은 5xx 로 재시도를 부른다.
// 본문에서는 orderId, secret 만 쓴다. 상태의 정본은 서버가 토스 결제 조회 API 로 다시 얻는다.

import { z } from "zod";

export const TOSS_WEBHOOK_CODE = {
  TOSS_SECRET_MISSING: "TOSS_SECRET_MISSING",
  TOSS_QUERY_FAILED: "TOSS_QUERY_FAILED",
  ORDER_FINALIZE_FAILED: "ORDER_FINALIZE_FAILED",
  PROGRAM_ACCESS_REVOKE_FAILED: "PROGRAM_ACCESS_REVOKE_FAILED",
} as const;

// 레거시 가상계좌 웹훅({ orderId, secret, ... })과 PAYMENT_STATUS_CHANGED({ data: { orderId, secret, ... } }) 두 형태를 받는다.
export const tossWebhookBody = z.looseObject({
  orderId: z.unknown().optional(),
  secret: z.unknown().optional(),
  data: z.unknown().optional(),
});

export const tossWebhookResponse = z.looseObject({
  ignored: z.boolean().optional(),
  reason: z.string().optional(),
  code: z.string().optional(),
  status: z.string().optional(),
  unchanged: z.boolean().optional(),
  access: z.unknown().optional(),
  revoke: z.unknown().optional(),
  autoCanceled: z.boolean().optional(),
  // 늦은 승인 자동 취소가 실패해 시스템 환불 신청을 만들었다(관리자가 환불처리로 마친다).
  autoCancelFailed: z.boolean().optional(),
  // 닫힌 주문에 가상계좌 입금이 와서 계좌 없는 시스템 환불 신청을 만들었다(학부모가 계좌를 넣은 뒤 관리자가 마친다).
  lateDepositRefund: z.boolean().optional(),
  // 닫힌 주문의 미입금 가상계좌를 토스에서 취소했다(또는 취소가 실패해 주문에 기록만 했다).
  virtualAccountCanceled: z.boolean().optional(),
  virtualAccountCancelFailed: z.boolean().optional(),
});
