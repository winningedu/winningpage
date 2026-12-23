// 환불 함수(fn_refund_quote, fn_request_refund, fn_respond_refund)의 거부 사유(SQLSTATE WC0xx)를 problem 응답으로 바꾼다.
// code 는 함수가 raise 한 SQLSTATE 그대로이고 화면이 code 로 문구를 고른다. 모르는 오류의 원문(내부 사정)은 응답에 싣지 않는다.
// 던져진 값은 onError 가 로그만 남기고 500 으로 바꾼다.

import { REFUND_ERROR } from "@winning/shared/mypage/refund.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

const STATUS_BY_CODE: Record<string, number> = {
  [REFUND_ERROR.NOT_OWNED]: 403,
  [REFUND_ERROR.NOT_REFUNDABLE]: 409,
  [REFUND_ERROR.ALREADY_REQUESTED]: 409,
  [REFUND_ERROR.RESPOND_NOT_FOUND]: 404,
  [REFUND_ERROR.RESPOND_NOT_ALLOWED]: 403,
  [REFUND_ERROR.ALREADY_RESPONDED]: 409,
  [REFUND_ERROR.REJECT_REASON_REQUIRED]: 400,
  [REFUND_ERROR.ALREADY_REFUNDED]: 409,
  [REFUND_ERROR.PARENT_REJECTED]: 409,
  [REFUND_ERROR.ACCOUNT_REQUIRED]: 400,
  [REFUND_ERROR.ITEMS_INVALID]: 409,
  [REFUND_ERROR.ITEMS_OVERLAP]: 409,
  [REFUND_ERROR.ACCOUNT_PARENT_NAMED_NOT_ALLOWED]: 409,
  [REFUND_ERROR.ACCOUNT_NOT_SETTABLE]: 409,
  [REFUND_ERROR.ALREADY_REJECTED]: 409,
  [REFUND_ERROR.REAPPLY_NOT_ALLOWED]: 409,
};

export function refundError(error: { code?: string } & Error): Error {
  const status = error.code ? STATUS_BY_CODE[error.code] : undefined;
  if (!error.code || status === undefined) return error;
  return new ProblemError(status, error.code, error.code);
}
