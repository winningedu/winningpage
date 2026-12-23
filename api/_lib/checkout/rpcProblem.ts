// 결제 RPC 가 raise 한 SQLSTATE 를 problem 응답으로 옮긴다. 표에 없는 오류는 그대로 던져 500 으로 남긴다.

import { CHECKOUT_CODE } from "@winning/shared/checkout/codes.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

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

const NOT_PURCHASABLE: RpcProblem = {
  status: 409,
  message: "지금은 살 수 없는 상품이에요.",
  code: CHECKOUT_CODE.PURCHASE_PRODUCT_NOT_ALLOWED,
};
const INVALID_PURCHASE: RpcProblem = {
  status: 400,
  message: "주문 내용을 확인해 주세요.",
  code: PROBLEM_CODE.VALIDATION_FAILED,
};

/** fn_parent_create_purchase: 학부모 회원 아님, 연결된 자녀 아님, 본인 구매에 허용되지 않은 상품과 쿠폰, 살 수 없는 상품(WC056 WC064 WC065 WC067), 잘못된 목록, 수량, 금액, id 형식(22P02).
 * 자녀용은 안에서 fn_respond_enrollment 를 부르지만 방금 만든 주문이라 WC021 WC022 WC023 WC040 WC060 은 나올 수 없다. 거기서 나올 수 있는 것은 쿠폰 소진 직전 재검증(WC031)이고, 금액 오류(WC001)는 위와 같다. */
export const PARENT_PURCHASE_PROBLEMS: RpcProblemTable = {
  WC185: {
    status: 403,
    message: "학부모 회원만 직접 결제할 수 있어요.",
    code: CHECKOUT_CODE.NOT_ORDER_PARENT,
  },
  WC186: {
    status: 403,
    message: "연결된 자녀에게만 결제를 만들 수 있어요.",
    code: CHECKOUT_CODE.CHILD_NOT_LINKED,
  },
  WC187: {
    status: 409,
    message: "본인 구매는 학습진단과 성장설계만 할 수 있어요.",
    code: CHECKOUT_CODE.PURCHASE_PRODUCT_NOT_ALLOWED,
  },
  WC188: {
    status: 409,
    message: "본인 구매에는 쿠폰을 쓸 수 없어요.",
    code: CHECKOUT_CODE.PURCHASE_COUPON_NOT_ALLOWED,
  },
  WC031: {
    status: 409,
    message: "방금 다른 곳에서 쓴 쿠폰이 있어요. 쿠폰을 다시 골라 주세요.",
    code: CHECKOUT_CODE.PURCHASE_COUPON_NOT_ALLOWED,
  },
  WC056: NOT_PURCHASABLE,
  WC064: NOT_PURCHASABLE,
  WC065: NOT_PURCHASABLE,
  WC067: NOT_PURCHASABLE,
  WC054: INVALID_PURCHASE,
  WC068: INVALID_PURCHASE,
  WC001: INVALID_PURCHASE,
  "22P02": INVALID_PURCHASE,
};

export function rpcProblem(error: unknown, table: RpcProblemTable): never {
  const code = (error as { code?: unknown } | null)?.code;
  const known = typeof code === "string" ? table[code] : undefined;
  if (!known) throw error;
  throw new ProblemError(known.status, known.message, known.code);
}
