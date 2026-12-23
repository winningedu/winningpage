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
  /** 토스가 환불계좌의 번호나 예금주가 결제한 구매자명과 맞지 않다고 거절했다(토스 코드 INVALID_REFUND_ACCOUNT_INFO). */
  REFUND_ACCOUNT_MISMATCH: "REFUND_ACCOUNT_MISMATCH",
  // 토스가 결제를 더는 취소할 수 없다고 답했다(EXCEED_MAX_REFUND_DUE, 취소되지 않은 NOT_CANCELABLE_PAYMENT). 현금 환급으로 처리한다.
  CARD_CANCEL_UNAVAILABLE: "CARD_CANCEL_UNAVAILABLE",
  /** 학부모 명의 계좌로 받는 신청이라 토스 자동 환불 대상이 아니다. 현금 환급으로 처리한다. */
  REFUND_PARENT_ACCOUNT: "REFUND_PARENT_ACCOUNT",
  REFUND_COMPLETE_FAILED: "REFUND_COMPLETE_FAILED",
  /** 늦은 승인을 돌려주는 시스템 환불 신청인데 금액이 결제 전액이 아니다. */
  SYSTEM_REFUND_AMOUNT_FIXED: "SYSTEM_REFUND_AMOUNT_FIXED",
  /** 아직 관리자 승인 전인 환불 신청(DB 함수 코드). */
  NOT_APPROVED: "WC035",
  /** 카드 환불을 할 수 없는 상태(DB 함수 코드). */
  STATUS_NOT_REFUNDABLE: "WC036",
  /** 직접 받은 계좌를 넣을 수 있는 신청이 아니다(DB 함수 코드). */
  ACCOUNT_NOT_SETTABLE: "WC134",
  /** 기준 환불액과 다른 금액인데 조정 사유가 없다(DB 함수 코드). */
  ADJUST_REASON_REQUIRED: "WC165",
  /** 그사이 최대 환불 금액이 줄어 요청 금액이 넘는다(DB 함수 코드). */
  AMOUNT_OVER_MAX: "WC144",
  /** 이미 결제사에 보낸 금액과 다른 금액이다(DB 함수 코드). */
  AMOUNT_ALREADY_SENT: "WC166",
} as const;

/** 관리자가 환불 금액 계산 창에서 넣는 받는 계좌다. */
export const refundAccountSchema = z.object({
  bank: z.string().trim().min(1, "은행을 선택해 주세요."),
  account: z.string().trim().min(1, "계좌번호를 입력해 주세요."),
  holder: z.string().trim().min(1, "예금주를 입력해 주세요."),
});

/** 환불 신청 창에서 정한 환불 금액과 조정 사유(REV-01-2#5). 카드 환불과 현금 환급이 같이 쓴다. */
export const refundAmountFields = {
  amount: z.number().int().positive().exactOptional(),
  adjustReason: z.string().trim().max(200).exactOptional(),
};

export const completeRefundBody = z.object({
  ...refundAmountFields,
  refundRequestId: z.union([z.string().min(1), z.number().int().positive()], {
    error: "refundRequestId 가 필요합니다.",
  }),
  /** 토스가 계좌를 거절한 신청에서 관리자가 결제한 사람에게 직접 받은 계좌(REV-02-1#2). 신청에 저장한 뒤 이 계좌로 취소를 보낸다. */
  account: refundAccountSchema.exactOptional(),
});

export const completeRefundResponse = z.looseObject({
  alreadyCompleted: z.boolean().optional(),
  refund: z.unknown().optional(),
});
