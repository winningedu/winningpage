// 카드 환불 완료 처리 계약. POST /api/complete-refund 의 요청, 응답 스키마와 problem code.
// 토스 결제취소가 성공해야만 환불 신청을 완료로 바꾼다. 어드민(환불 신청 메뉴 수정 권한)만 부른다.
// 오류는 problem 이고 토스가 준 오류 코드는 확장 멤버 tossCode 로 실린다. WC035, WC036, WC039 같은 코드는 DB 함수의 도메인 예외 코드를 그대로 쓴다.

import { z } from "zod";

export const COMPLETE_REFUND_CODE = {
  REFUND_NOT_FOUND: "REFUND_NOT_FOUND",
  ORDER_NOT_FOUND: "ORDER_NOT_FOUND",
  PAYMENT_KEY_MISSING: "PAYMENT_KEY_MISSING",
  TOSS_SECRET_MISSING: "TOSS_SECRET_MISSING",
  TOSS_QUERY_FAILED: "TOSS_QUERY_FAILED",
  REFUND_ACCOUNT_REQUIRED: "REFUND_ACCOUNT_REQUIRED",
  TOSS_CANCEL_FAILED: "TOSS_CANCEL_FAILED",
  REFUND_COMPLETE_FAILED: "REFUND_COMPLETE_FAILED",
  /** 아직 관리자 승인 전인 환불 신청(DB 함수 코드). */
  NOT_APPROVED: "WC035",
  /** 카드 환불을 할 수 없는 상태(DB 함수 코드). */
  STATUS_NOT_REFUNDABLE: "WC036",
} as const;

export const completeRefundBody = z.object({
  refundRequestId: z.union([z.string().min(1), z.number().int().positive()], {
    error: "refundRequestId 가 필요합니다.",
  }),
});

export const completeRefundResponse = z.looseObject({
  alreadyCompleted: z.boolean().optional(),
  refund: z.unknown().optional(),
});
