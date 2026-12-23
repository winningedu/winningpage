import { COMPLETE_REFUND_CODE } from "@winning/shared/payment/complete-refund.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

/** 창에서 연 신청이 그사이 처리할 수 없는 상태가 됐을 때의 안내(REV-01-2#9). */
export const ALREADY_HANDLED = "이미 처리된 신청입니다. 창을 다시 열어 주세요.";

// 금액 조정 함수(fn_set_refund_amount)가 던지는 코드의 안내. 창의 금액과 서버 상태가 어긋난 경우다.
export const REFUND_AMOUNT_ERROR_MESSAGE: Record<string, string> = {
  WC036: ALREADY_HANDLED,
  WC135:
    "늦은 결제를 돌려주는 시스템 환불은 결제 금액 전액으로만 처리할 수 있습니다.",
  WC144:
    "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
  WC165: "기준 환불액과 다르게 조정하는 경우 조정 사유를 입력해주세요.",
  WC166:
    "이미 결제사에 보낸 금액이 있어 다른 금액으로 바꿀 수 없습니다. 창을 다시 열어 주세요.",
};

/** fn_set_refund_amount 의 오류를 problem 으로 바꾼다. */
export function refundAmountProblem(error: {
  code?: string;
  message?: string;
}) {
  const code = error.code ?? "";
  const message = REFUND_AMOUNT_ERROR_MESSAGE[code];
  if (message) {
    return new ProblemError(
      409,
      message,
      code === "WC135" ? COMPLETE_REFUND_CODE.SYSTEM_REFUND_AMOUNT_FIXED : code,
    );
  }
  console.error("환불 금액 저장 실패:", error);
  return new ProblemError(
    500,
    "환불 금액을 저장하지 못했습니다.",
    COMPLETE_REFUND_CODE.REFUND_COMPLETE_FAILED,
  );
}
