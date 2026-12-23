// 수동처리 환불 API 계약(/api/admin/manual-refunds). 서버(apps/api/_routes/admin/manual-refunds.ts)가 이 모양으로 받고 돌려주고, 브라우저가 같은 스키마로 보내고 검증한다.
// 컨텍스트 모양은 fn_manual_refund_context(supabase/migrations/20261208065858_manual_refund_context.sql)가 돌려주는 jsonb 와 같다.

import { z } from "zod";
import { passUsageSchema } from "#shared/refund/contract.js";

export type ManualRefundContext = z.output<typeof manualRefundContextSchema>;

export type ManualRefundQuote = z.output<typeof manualRefundQuoteSchema>;

export type ManualRefundQuoteParams = z.output<typeof manualRefundQuoteQuery>;

export type ManualRefundCreateBody = z.input<typeof manualRefundCreateBody>;

export type ManualRefundRow = z.output<typeof manualRefundRowSchema>;

export type ManualRefundStoredRow = z.output<
  typeof manualRefundStoredRowSchema
>;

/** 처리 중 줄의 다시 시도와 실패로 닫기가 받는 경로 값. 창 키는 매출 상세의 processing_manual_refund_window_key 다. */
export const manualRefundWindowParams = z.object({
  windowKey: z.uuid(),
});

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

/** grantIds 는 쉼표로 이은 구성(부여) id 다. 항목의 구성 일부만 환불할 때만 보낸다(REV-01-2#6). */
const grantIdsQuery = z
  .string()
  .transform((value) => value.split(","))
  .pipe(z.array(z.uuid()));

export const manualRefundQuoteQuery = z.object({
  orderId: z.string().min(1),
  orderItemIds: itemIdsQuery.optional(),
  grantIds: grantIdsQuery.optional(),
  requestDate: calendarDate,
});

/** 이용권이 남은 항목(live)과 이미 거둔 항목(revoked)은 REV-01-2#10 의 정의를 DB 함수가 낸다. */
const contextItemSchema = z.object({
  order_item_id: z.number(),
  name: text,
  live: z.boolean(),
  revoked: z.boolean(),
  /** 사용 횟수와 유효기간(REV-01-2#2). DB 함수가 아니라 API 가 붙인다. 이용권이 여럿이거나 없으면 null 이다. */
  pass_usage: passUsageSchema.nullable(),
  /** 따로 환불할 수 있는 구성이다(REV-01-2#6). 거둔 구성과 덤은 빠진다. */
  components: z.array(z.object({ grant_id: z.uuid(), name: z.string() })),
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
  /** 원 결제수단으로 돌려줄 수 없어 현금 환급을 고를 수 있다(REV-01-2#7). fn_manual_refund_cash_allowed 가 판정하고 API 가 붙인다. */
  cash_allowed: z.boolean(),
  /** 결제한 회원의 회원 정보 휴대폰이다. 학생이 결제하고 학부모 명의 계좌로 받는 현금 전용 건에서만 채운다(DB 함수가 아니라 API 가 profiles 에서 읽어 붙인다). */
  payer_phone: text,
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
  /** 청약철회 기간 안 요청의 환급 처리 기한이다(요청일부터 3영업일, REV-01-2#6). 그 밖의 요청은 null 이다. */
  refund_due_date: calendarDate.nullable(),
});

export const MANUAL_REFUND_KINDS = [
  "general",
  "legal_guardian_cancel",
] as const;

/** card 는 결제사(토스) 취소, cash 는 현금 환급이다. DB 의 refund_method 는 카드취소, 계좌이체 다(refund_requests 와 같은 말). */
export const MANUAL_REFUND_METHODS = ["card", "cash"] as const;

export const MANUAL_REFUND_METHOD_LABEL = {
  card: "카드취소",
  cash: "계좌이체",
} as const;

export const MANUAL_REFUND_REASON_MAX = 200;

export const MANUAL_REFUND_CODE = {
  /** 토스 결제취소 결과를 알 수 없다(5xx, 시간 초과, 네트워크). 줄은 처리 중으로 남는다. 같은 창 키와 같은 내용으로 다시 보내면 토스에 취소가 있는지 먼저 보고 이어받는다. */
  TOSS_OUTCOME_UNKNOWN: "MANUAL_REFUND_TOSS_OUTCOME_UNKNOWN",
  /** 실패로 닫기 전에 결제사 조회가 되지 않았다(키, 접근 정책, 네트워크). 확인 없이 닫는 길은 없어 줄은 처리 중으로 남는다. */
  TOSS_LOOKUP_FAILED: "MANUAL_REFUND_TOSS_LOOKUP_FAILED",
  /** 결제사에서 더 취소할 수 있는 잔액(balanceAmount)보다 큰 금액이다. 줄은 실패로 닫힌다. */
  TOSS_BALANCE_EXCEEDED: "MANUAL_REFUND_TOSS_BALANCE_EXCEEDED",
} as const;

export const MANUAL_CASH_REGISTERED_MESSAGE =
  "현금 환불 건으로 등록되었습니다. 송금 완료 후 완료 처리 목록에서 마무리해주세요.";

export const manualRefundStatusSchema = z.enum([
  "processing",
  "completed",
  "cash_pending",
  "failed",
]);

/**
 * 환불 창 하나가 보내는 수동처리 환불. windowKey 는 창을 열 때 한 번 만든 uuid 이고, 같은 창의 재시도는 같은 값을 쓴다(결제사 Idempotency-Key 이기도 하다).
 * 부모 명의 계좌인지는 서버가 저장된 환불 계좌 힌트로 가리므로 본문에 없다.
 */
export const manualRefundCreateBody = z.object({
  windowKey: z.uuid(),
  orderId: z.string().min(1),
  orderItemIds: z.array(z.number().int().positive()),
  /** 항목의 구성 일부만 환불할 때 고른 부여 id(REV-01-2#6). 모두 고르면 보내지 않는다. */
  grantIds: z.array(z.uuid()).min(1).optional(),
  kind: z.enum(MANUAL_REFUND_KINDS),
  method: z.enum(MANUAL_REFUND_METHODS),
  amount: z.number().int(),
  /** 매출조정에 체크해 계산값과 다른 금액을 직접 넣은 건이다(REV-01-2#10). */
  adjusted: z.boolean(),
  reason: z.string().trim(),
  requestDate: calendarDate,
  refundAccount: z
    .object({
      bank: z.string(),
      accountNumber: z.string(),
      holder: z.string(),
    })
    .optional(),
});

/** 환불 줄. 함수가 행 전체를 돌려주므로 쓰는 필드만 적고 나머지는 열어 둔다. 환불 처리 대장과 구분하려고 source 를 단다. */
export const manualRefundRowSchema = z.looseObject({
  id: z.number(),
  source: z.literal("manual"),
  status: manualRefundStatusSchema,
  amount: z.number(),
});

/** 처리 중 줄을 다시 보낼 때 DB 함수 fn_manual_refund_resume 이 돌려주는 저장된 줄. 쓰는 필드만 적는다. */
export const manualRefundStoredRowSchema = manualRefundRowSchema
  .omit({ source: true })
  .extend({
    order_id: z.string(),
    refund_kind: z.enum(MANUAL_REFUND_KINDS),
    request_date: calendarDate,
    refund_method: z.string(),
    reason: z.string(),
    refund_bank: text,
    refund_account: text,
    refund_holder: text,
  });
