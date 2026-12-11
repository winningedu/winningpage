// 마이페이지 환불 계약. 환불 금액 산정(GET /api/mypage/refund-quote), 환불 신청(POST /api/mypage/refund-request),
// 학부모 환불 응답(POST /api/mypage/refund-response), 주문 항목의 상품(GET /api/mypage/order-items)의 요청, 응답 스키마와 problem code.
// 코드 값(WC005 등)은 fn_refund_quote, fn_request_refund, fn_respond_refund 가 raise 하는 SQLSTATE 그대로다. 문구는 화면이 code 로 고른다.

import { z } from "zod";

export type RefundQuote = z.output<typeof refundQuoteResponse>;
export type RefundQuoteLine = RefundQuote["lines"][number];

export const REFUND_ERROR = {
  NOT_OWNED: "WC005",
  NOT_REFUNDABLE: "WC006",
  ALREADY_REQUESTED: "WC007",
  /** 응답할 환불 신청 행이 없다(화면 문구는 "이미 처리된 환불 요청"). */
  RESPOND_NOT_FOUND: "WC026",
  RESPOND_NOT_ALLOWED: "WC027",
  ALREADY_RESPONDED: "WC028",
  REJECT_REASON_REQUIRED: "WC029",
  ALREADY_REFUNDED: "WC037",
  PARENT_REJECTED: "WC057",
  ACCOUNT_REQUIRED: "WC058",
  ITEMS_INVALID: "WC060",
  ITEMS_OVERLAP: "WC061",
  /** 학부모 명의 계좌 표시는 학생이 결제한 가상계좌 주문에만 쓸 수 있다. */
  ACCOUNT_PARENT_NAMED_NOT_ALLOWED: "WC131",
  /** 환불계좌를 넣을 수 있는 시스템 환불 신청(승인, 가상계좌 주문)이 아니다. */
  ACCOUNT_NOT_SETTABLE: "WC134",
  /** 관리자가 학부모 승인 전에 반려한 신청이라 학부모가 응답할 수 없다. */
  ALREADY_REJECTED: "WC155",
  /** 다시 신청할 수 있는 반려한 시스템 환불 신청(자동 취소 실패)이 아니다. */
  REAPPLY_NOT_ALLOWED: "WC168",
} as const;

const orderId = z.string().min(1);
const itemId = z.number().int().positive();

export const refundQuoteQuery = z.object({
  order_id: orderId,
  /** 쉼표로 이은 order_item_id. 없으면 주문 전체 산정이다. */
  order_item_ids: z
    .string()
    .regex(/^\d+(,\d+)*$/)
    .transform((value) => value.split(",").map(Number))
    .optional(),
});

/** lines 는 jsonb 라 서버가 이 스키마로 좁힌다. */
export const refundQuoteLines = z.array(
  z.looseObject({
    order_item_id: z.number(),
    item_name: z.string(),
    paid_allocated: z.number(),
    refund: z.number(),
    policy_code: z.string().exactOptional(),
  }),
);

export const refundQuoteResponse = z.looseObject({
  refund_amount: z.number(),
  fee_amount: z.number(),
  gross_amount: z.number(),
  policy_code: z.string(),
  scope: z.string(),
  coupon_restore: z.boolean(),
  lines: refundQuoteLines,
});

const refundAccount = {
  refund_bank: z.string().exactOptional(),
  refund_account: z.string().exactOptional(),
  refund_holder: z.string().exactOptional(),
  /** 학생이 결제한 가상계좌 주문에서 학생 명의 계좌가 없어 학부모 명의 계좌로 받는다. 어드민이 현금 환급으로 처리한다. */
  account_parent_named: z.boolean().exactOptional(),
};

/** 금액은 받지 않는다. 서버가 fn_refund_quote 로 다시 산정해 기록한다. */
export const requestRefundBody = z.strictObject({
  order_id: orderId,
  reason: z.string().min(1),
  /** 구성서비스 일부만 신청할 때만 싣는다. 없으면 주문 전체다. */
  order_item_ids: z.array(itemId).min(1).exactOptional(),
  ...refundAccount,
});

export const requestRefundResponse = z.looseObject({
  id: z.number(),
  order_id: z.string(),
  status: z.string(),
  approval_status: z.string(),
});

export const respondRefundBody = z.strictObject({
  refund_request_id: z.number().int().positive(),
  approve: z.boolean(),
  /** 반려일 때만 싣는다. */
  reject_reason: z.string().exactOptional(),
  ...refundAccount,
});

export const respondRefundResponse = z.looseObject({
  id: z.number(),
  status: z.string(),
  approval_status: z.string(),
});

/** 계좌 없는 시스템 환불 신청(닫힌 주문의 가상계좌 입금)에 학부모가 넣는 환불계좌. 세 칸 모두 필수다. */
export const setRefundAccountBody = z.strictObject({
  refund_request_id: z.number().int().positive(),
  refund_bank: z.string().trim().min(1),
  refund_account: z.string().trim().min(1),
  refund_holder: z.string().trim().min(1),
  account_parent_named: z.boolean().exactOptional(),
});

export const setRefundAccountResponse = z.looseObject({
  id: z.number(),
  status: z.string(),
});

/** 반려한 자동 취소 실패 신청의 다시 신청(REV-02#1). */
export const reapplyRefundBody = z.strictObject({
  refund_request_id: z.number().int().positive(),
});

export const reapplyRefundResponse = z.looseObject({ id: z.number() });

export const orderItemsQuery = z.object({ order_id: orderId });

export const orderItemsResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      id: z.number(),
      product_id: z.string().nullable(),
    }),
  ),
});
