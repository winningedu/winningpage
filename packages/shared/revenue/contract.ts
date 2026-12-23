// 매출 API 계약(루트 경로 GET /api/admin/revenue). 서버(apps/api/_routes/admin/revenue.ts)가 요청 스키마로 검증하고, 브라우저(매출 및 결제 화면)가 응답 스키마로 검증한다.

import { z } from "zod";

/** 브라우저가 보내는 모양. */
export type RevenueQueryInput = z.input<typeof revenueQuery>;

export type RevenueRow = z.output<typeof revenueRowSchema>;

export type RevenueItemContact = z.output<typeof revenueItemContactSchema>;

export type RevenueResponse = z.output<typeof revenueResponseSchema>;

export const SETTLEMENT_STATUSES = [
  "정산대기",
  "정산완료",
  "매출취소",
] as const;

/** GET 쿼리. from 포함, to 미포함인 ISO Z 시각이고 from 이 to 보다 앞이어야 한다. */
export const revenueQuery = z
  .object({ from: z.iso.datetime(), to: z.iso.datetime() })
  .refine((value) => Date.parse(value.from) < Date.parse(value.to), {
    message: "from 은 to 보다 앞이어야 합니다.",
    path: ["from"],
  });

/** 줄 하나 경로의 :id. order_item_id 다. */
export const revenueItemParams = z.object({
  id: z.coerce.number().int().positive(),
});

// REV-01#16.3 "매출 상세"가 따로 받는 값. 가리지 않은 번호는 여기로만 나간다.
export const revenueItemContactSchema = z.object({
  order_item_id: z.number(),
  payer_phone: z.string().nullable(),
});

// admin_revenue_items 뷰 한 줄. order_item_id 는 bigint 라 JSON 숫자로 온다.
export const revenueRowSchema = z.object({
  order_item_id: z.number(),
  order_id: z.string(),
  paid_at: z.string().nullable(),
  // 결제 일시가 비는 결제대기 줄(REV-01#12.8)의 기준 시각. 결제 줄은 paid_at, 결제대기 줄은 주문을 만든 시각이다. 결제일 기간과 늦은 것부터의 정렬이 이 값을 쓴다.
  listed_at: z.string(),
  payer_name: z.string().nullable(),
  payer_email: z.string().nullable(),
  // REV-01#13 "연락처". 서버가 가운데를 가린 값이다. 전체 번호는 상세 GET 만 준다.
  payer_phone_masked: z.string().nullable(),
  student_name: z.string().nullable(),
  service_key: z.string().nullable(),
  item_name: z.string().nullable(),
  list_amount: z.number().nullable(),
  discount_amount: z.number().nullable(),
  paid_amount: z.number().nullable(),
  refunded_amount: z.number().nullable(),
  revenue_status: z.string(),
  net_amount: z.number().nullable(),
  // 토스 결제 응답에서 뽑은 결제수단 정보(REV-01#14). 카드사는 코드라 화면이 이름으로 바꾼다.
  method: z.string().nullable(),
  card_issuer_code: z.string().nullable(),
  approve_no: z.string().nullable(),
  easy_pay_provider: z.string().nullable(),
  // 수동처리 버튼이 보이는지(REV-01#17). 결제 끝난 주문, 최대 환불 금액 1원 이상, 열린 신청 없음을 DB 함수가 판정한다.
  manual_refund_available: z.boolean(),
  // 상태 말(REV-01#12)을 가리는 주문 단위 값. 환불한 금액은 처리완료 환불만 센다. 승인하기가 여는 신청은 학부모 승인이 끝난 열린 신청이다.
  order_refunded_amount: z.number(),
  has_open_request: z.boolean(),
  open_refund_request_id: z.number().nullable(),
  has_ledger_row: z.boolean(),
  has_cash_pending: z.boolean(),
  has_live_pass: z.boolean(),
  all_passes_revoked: z.boolean(),
  max_refund_amount: z.number(),
  // 서버가 정한 상태 말(fn_order_status_words)과 처리 중 수동처리(REV-01#17). 처리 중 줄은 주문마다 하나이고 그 창 키를 싣는다.
  status_word: z.string().nullable(),
  status_partial: z.boolean().nullable(),
  has_processing_manual_refund: z.boolean(),
  processing_manual_refund_window_key: z.uuid().nullable(),
  // REV-01#16.5 매출조정 이력이 있는 줄. 실납부금액 아래에 "조정 반영"을 적는다.
  adjusted: z.boolean(),
  // REV-01#12.11 정산상태. 결제를 일일 정산이 세는 날의 마감으로 정하고, 매출취소한 줄은 매출취소다.
  settlement_status: z.enum(SETTLEMENT_STATUSES),
});

export const revenueResponseSchema = z.object({
  items: z.array(revenueRowSchema),
});
