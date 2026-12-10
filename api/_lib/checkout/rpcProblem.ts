// 결제 RPC 가 raise 한 SQLSTATE 를 problem 응답으로 옮긴다. 표에 없는 오류는 그대로 던져 500 으로 남긴다.

import { CHECKOUT_CODE } from "../../../shared/checkout/codes.js";
import { ProblemError } from "../hono/problem.js";

interface RpcProblem {
  status: 400 | 403 | 404 | 409;
  message: string;
  code: string;
}

export type RpcProblemTable = Record<string, RpcProblem>;

const NOT_FOUND: RpcProblem = {
  status: 404,
  message: "결제 요청을 찾을 수 없습니다.",
  code: CHECKOUT_CODE.ORDER_NOT_FOUND,
};
const NOT_PARENT: RpcProblem = {
  status: 403,
  message: "학부모 본인만 진행할 수 있는 결제 요청입니다.",
  code: CHECKOUT_CODE.NOT_ORDER_PARENT,
};
const NOT_PENDING: RpcProblem = {
  status: 409,
  message: "이미 처리된 결제 요청입니다.",
  code: CHECKOUT_CODE.ORDER_NOT_PENDING,
};

/** fn_respond_enrollment: 주문 없음, 학부모 아님, 이미 처리됨(승인 축, 주문 상태 축), 학생이 결제 중이라 반려 불가, 반려 사유 필수. */
export const RESPOND_PROBLEMS: RpcProblemTable = {
  WC021: NOT_FOUND,
  WC022: NOT_PARENT,
  WC023: NOT_PENDING,
  WC040: NOT_PENDING,
  WC060: {
    status: 409,
    message: "학생이 결제를 진행하고 있어 반려할 수 없습니다.",
    code: CHECKOUT_CODE.PAYMENT_IN_PROGRESS,
  },
  WC025: {
    status: 400,
    message: "반려 사유를 입력해 주세요.",
    code: CHECKOUT_CODE.REJECT_REASON_REQUIRED,
  },
};

/** fn_consent_enrollment: 주문 없음, 학부모 아님, 이미 처리됨(승인 축, 주문 상태 축), 연결 해제, 학생이 만 14세 미만이거나 생년월일이 없음. 앞의 코드는 fn_respond_enrollment 와 같다. */
export const CONSENT_PROBLEMS: RpcProblemTable = {
  WC162: {
    status: 409,
    message:
      "학부모 동의만으로 승인하는 방식은 이제 쓸 수 없어요. 요청을 반려하거나 직접 결제해 주세요.",
    code: CHECKOUT_CODE.CONSENT_CLOSED,
  },
  WC021: NOT_FOUND,
  WC022: NOT_PARENT,
  WC023: NOT_PENDING,
  WC040: NOT_PENDING,
  WC042: {
    status: 409,
    message: "학부모 연결이 해제되어 동의할 수 없습니다.",
    code: CHECKOUT_CODE.PARENT_LINK_REMOVED,
  },
  WC044: {
    status: 403,
    message:
      "만 14세 미만이거나 생년월일이 없는 학생은 본인 명의로 결제할 수 없어요. 요청을 반려하고 직접 결제해 주세요.",
    code: CHECKOUT_CODE.STUDENT_AGE_NOT_ELIGIBLE,
  },
};

/** fn_parent_create_enrollment: 원 주문 없음, 학부모 아님, 원 주문이 이미 처리됨, 학생이 결제 중이라 상품 변경 불가. */
export const CREATE_PROBLEMS: RpcProblemTable = {
  WC051: NOT_FOUND,
  WC052: NOT_PARENT,
  WC053: NOT_PENDING,
  WC060: {
    status: 409,
    message: "학생이 지금 결제하고 있어 상품을 바꿀 수 없습니다.",
    code: CHECKOUT_CODE.PAYMENT_IN_PROGRESS,
  },
};

export function rpcProblem(error: unknown, table: RpcProblemTable): never {
  const code = (error as { code?: unknown } | null)?.code;
  const known = typeof code === "string" ? table[code] : undefined;
  if (!known) throw error;
  throw new ProblemError(known.status, known.message, known.code);
}
