// 마이페이지 결제 내역 계약. GET /api/mypage/orders 의 응답 스키마와, 결제 대기 주문 목록(pending-orders)이 함께 쓰는 주문 조각.
// 칸은 결제 화면(목록, 상세, 영수증, 환불 신청)이 읽는 것만 싣는다. 카드, 가상계좌, 간편결제, 현금영수증은 토스 승인 응답(orders.raw)의 하위 객체를 그대로 담는다.

import { z } from "zod";

export type MyOrder = z.output<typeof myOrder>;

export const orderItem = z.object({
  name: z.string(),
  list_price: z.number(),
  price: z.number(),
  quantity: z.number(),
  product_id: z.string().nullable(),
});

const couponTitle = z.object({ title: z.string().nullable() });

export const couponRedemption = z.object({
  discount_amount: z.number(),
  voided_at: z.string().nullable(),
  // 비활성 쿠폰이면 embed 가 null 이다.
  coupons: z.union([couponTitle, z.array(couponTitle)]).nullable(),
});

const card = z.object({
  cardType: z.string().exactOptional(),
  issuerCode: z.string().exactOptional(),
  number: z.string().exactOptional(),
  installmentPlanMonths: z.number().exactOptional(),
  approveNo: z.string().exactOptional(),
});

const virtualAccount = z.object({
  customerName: z.string().exactOptional(),
  dueDate: z.string().exactOptional(),
  bank: z.string().exactOptional(),
  bankCode: z.string().exactOptional(),
  accountNumber: z.string().exactOptional(),
  refundReceiveAccount: z
    .object({
      bank: z.string().exactOptional(),
      accountNumber: z.string().exactOptional(),
      holderName: z.string().exactOptional(),
    })
    // 환불계좌가 생기기 전에는 토스가 null 로 돌려준다.
    .nullable()
    .exactOptional(),
});

const easyPay = z.object({ provider: z.string().exactOptional() });

const cashReceipt = z.object({
  type: z.string().exactOptional(),
  issueNumber: z.string().exactOptional(),
  receiptUrl: z.string().exactOptional(),
});

export const myOrder = z.object({
  id: z.string(),
  order_name: z.string().nullable(),
  amount: z.number(),
  created_at: z.string(),
  paid_at: z.string().nullable(),
  status: z.string(),
  approval_status: z.string(),
  // parent_pays 학부모 결제, consent_only 학부모가 동의만 하고 학생이 결제.
  approval_method: z.string(),
  reject_reason: z.string().nullable(),
  method: z.string().nullable(),
  vat: z.union([z.string(), z.number()]).nullable(),
  card: card.nullable(),
  virtual_account: virtualAccount.nullable(),
  easy_pay: easyPay.nullable(),
  cash_receipt: cashReceipt.nullable(),
  approved_at: z.string().nullable(),
  order_items: z.array(orderItem),
  list_amount: z.number(),
  discount_amount: z.number(),
  coupon_redemptions: z.array(couponRedemption),
  /** 결제한 사람에게 보낸 자동 취소 안내와 환불 계좌 입력 요청의 결과(sent, failed, no_phone). 안 보냈거나 결제한 사람이 아니면 null. */
  payer_notice_state: z.enum(["sent", "failed", "no_phone"]).nullable(),
  /** 서버가 정한 결제 상태 말(fn_my_order_status): 결제 완료, 일부 환불, 환불 완료, 환불 대기, 결제 취소, 입금 기한 만료, 결제 대기. orders.status 로 다시 정하지 않는다. */
  status_word: z.string(),
  /** 처리완료 환불 신청과 처리완료 수동처리의 합계(원). */
  refunded_amount: z.number(),
  /** 지금 환불 신청할 수 있는 최대 금액(원). 0이면 [환불 신청]을 보이지 않는다. */
  max_refund_amount: z.number(),
});

/** fn_my_order_status 가 주문마다 돌려주는 줄. GET /api/mypage/orders 가 주문에 합쳐 싣는다. */
export const myOrderStatusRow = z.object({
  order_id: z.string(),
  status_word: z.string(),
  refunded_amount: z.number(),
  max_refund_amount: z.number(),
});

export const myRefund = z.object({
  id: z.number(),
  order_id: z.string(),
  order_name: z.string().nullable(),
  amount: z.number(),
  gross_amount: z.number().nullable(),
  reason: z.string().nullable(),
  status: z.string(),
  approval_status: z.string(),
  student_profile_id: z.string(),
  created_at: z.string(),
  // 산정 라인 배열(jsonb). 원소 키는 산정 시점 버전에 따라 달라 소비 측이 방어적으로 읽는다.
  quote: z.unknown(),
  order_item_ids: z.array(z.number()).nullable(),
  terms_version: z.string(),
  /** 학생이 결제한 가상계좌 주문에서 학생 명의 계좌가 없어 학부모 명의 계좌로 받는 신청이다. */
  account_parent_named: z.boolean(),
  /** 토스 웹훅이 닫힌 주문의 늦은 결제를 돌려주려고 만든 신청이다. */
  created_by_system: z.boolean(),
  /** 보는 사람이 마이페이지에서 환불계좌를 넣어야 한다(계좌 없는 시스템 신청, 토스가 계좌를 거절한 신청). */
  needs_refund_account: z.boolean(),
  /** 토스가 넣은 계좌를 거절해 결제한 사람이 다시 넣어야 한다. */
  account_rejected: z.boolean(),
  /** 반려한 자동 취소 실패 신청을 보는 사람(결제한 사람, 학부모)이 다시 신청할 수 있다. */
  can_reapply: z.boolean(),
});

export const myOrdersResponse = z.looseObject({
  orders: z.array(myOrder),
  refunds: z.array(myRefund),
});
