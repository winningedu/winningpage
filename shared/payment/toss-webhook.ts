// 토스 웹훅 계약. POST /api/toss-webhook 의 요청, 응답 스키마와 problem code.
// 토스는 상태 코드만 읽는다. 영구 오류(재시도해도 같은 결과)는 200 ignored 로 닫아 재시도 폭주를 막고, 일시 오류와 설정 누락은 5xx 로 재시도를 부른다.
// 본문에서는 orderId, secret 만 쓴다. 상태의 정본은 서버가 토스 결제 조회 API 로 다시 얻는다.

import { z } from "zod";

export const TOSS_WEBHOOK_CODE = {
  TOSS_SECRET_MISSING: "TOSS_SECRET_MISSING",
  TOSS_QUERY_FAILED: "TOSS_QUERY_FAILED",
  ORDER_FINALIZE_FAILED: "ORDER_FINALIZE_FAILED",
  PROGRAM_ACCESS_REVOKE_FAILED: "PROGRAM_ACCESS_REVOKE_FAILED",
  // 반려, 대체된 주문의 늦은 승인을 토스가 취소해 주지 않았다. 5xx 라 토스가 웹훅을 다시 보낸다.
  AUTO_CANCEL_FAILED: "AUTO_CANCEL_FAILED",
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
});
