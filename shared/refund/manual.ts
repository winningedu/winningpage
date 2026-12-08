// 수동처리 환불 API 계약(/api/admin/manual-refunds). 서버(api/_routes/admin/manual-refunds.ts)가 이 모양으로 받고 돌려주고, 브라우저가 같은 스키마로 보내고 검증한다.
// 컨텍스트 모양은 fn_manual_refund_context(supabase/migrations/20261208065858_manual_refund_context.sql)가 돌려주는 jsonb 와 같다.

import { z } from "zod";

export type ManualRefundContext = z.output<typeof manualRefundContextSchema>;

export type ManualRefundQuote = z.output<typeof manualRefundQuoteSchema>;

export const manualRefundOrderQuery = z.object({
  orderId: z.string().min(1),
});

const text = z.string().nullable();

/** 달력 날짜 YYYY-MM-DD. 결제한 회원의 시간대로 자른 날이다. */
const calendarDate = z.iso.date();

/** orderItemIds 는 쉼표로 이은 주문 항목 id 다(이용권이 남은 항목이 없는 주문은 비운다). */
const itemIdsQuery = z
  .string()
  .regex(/^\d+(,\d+)*$/)
  .transform((value) => value.split(",").map(Number));

export const manualRefundQuoteQuery = z.object({
  orderId: z.string().min(1),
  orderItemIds: itemIdsQuery.optional(),
  requestDate: calendarDate,
});

/** 이용권이 남은 항목(live)과 이미 거둔 항목(revoked)은 REV-01-2#10 의 정의를 DB 함수가 낸다. */
const contextItemSchema = z.object({
  order_item_id: z.number(),
  name: text,
  live: z.boolean(),
  revoked: z.boolean(),
});

const refundAccountHintSchema = z.object({
  bank: text,
  account: text,
  holder: text,
  parent_named: z.boolean(),
});

export const manualRefundContextSchema = z.object({
  available: z.boolean(),
  max_refund: z.number(),
  order_status: z.string(),
  paid_at: text,
  list_amount: z.number().nullable(),
  discount_amount: z.number().nullable(),
  amount: z.number(),
  payer_name: text,
  student_name: text,
  /** 결제한 회원에게 저장된 시간대. 없으면 time_zone_missing 이 참이고 이 칸은 비어 있다. */
  payer_time_zone: text,
  time_zone_missing: z.boolean(),
  today_in_payer_zone: text,
  paid_date_in_payer_zone: text,
  is_virtual_account: z.boolean(),
  student_paid: z.boolean(),
  refund_account_hint: refundAccountHintSchema.nullable(),
  has_live_pass: z.boolean(),
  items: z.array(contextItemSchema),
});

/**
 * 고른 항목의 기본 환불 금액(REV-01-2#4). calculated 는 환불 규정 계산값, final 은 최대 환불 금액으로 맞춘 값이다.
 * clamped_reason 이 max 면 화면이 "최대 환불 금액 M원(낸 금액에서 이미 환불한 N원을 뺀 값)을 넘어 M원으로 맞췄습니다." 를 보인다.
 * 결제사 잔액(balanceAmount)으로 맞추는 일은 카드 환불을 보내는 POST 가 한다.
 */
export const manualRefundQuoteSchema = z.object({
  calculated: z.number(),
  final: z.number(),
  clamped_reason: z.literal("max").nullable(),
  max_refund: z.number(),
});
