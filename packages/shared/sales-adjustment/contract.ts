// 매출조정과 매출취소 API 계약(/api/admin/sales-adjustments, REV-05). 서버(apps/api/_routes/admin/sales-adjustments.ts)가 이 모양으로 받고 돌려주고, 브라우저가 같은 스키마로 보내고 검증한다.

import { z } from "zod";

export type SaleAdjustmentBody = z.output<typeof saleAdjustmentBody>;

export type SaleCancellationBody = z.output<typeof saleCancellationBody>;

export type SaleTarget = z.output<typeof saleTargetSchema>;

export type SaleTargetList = z.output<typeof saleTargetListSchema>;

export type SaleAdjustment = z.output<typeof saleAdjustmentSchema>;

export type SaleAdjustmentList = z.output<typeof saleAdjustmentListSchema>;

export type SaleCancellation = z.output<typeof saleCancellationSchema>;

export type SaleCancellationList = z.output<typeof saleCancellationListSchema>;

const TARGET_QUERY_MESSAGE = "이름, 주문번호 또는 승인번호를 입력해주세요.";

const ADJUST_INPUT_MESSAGE = "조정 후 금액과 세부 내용을 입력해주세요.";

/** 조정 유형과 취소 유형이 같은 목록을 쓴다(REV-05#3.2, #5.2). */
export const SALE_ADJUST_TYPES = ["특수사항", "기타사항", "업무실수"] as const;

const adjustType = z.enum(SALE_ADJUST_TYPES);

/**
 * 대상 조회 한 번에 싣는 주문 수와 검색어 길이(#708). 기획 문서에 값이 없어 학생 검색
 * (STUDENT_SEARCH_LIMIT, STUDENT_SEARCH_MAX_LENGTH) 과 같은 값을 쓴다.
 */
export const SALE_TARGET_LIMIT = 20;

export const SALE_TARGET_QUERY_MAX_LENGTH = 100;

/** 대상 조회(REV-05#2). */
export const saleTargetQuery = z.object({
  q: z
    .string({ error: TARGET_QUERY_MESSAGE })
    .trim()
    .min(1, TARGET_QUERY_MESSAGE)
    .max(SALE_TARGET_QUERY_MAX_LENGTH, TARGET_QUERY_MESSAGE),
});

/** 대상 매출 줄 하나(REV-05#3.1). paid_amount 는 그 줄의 지금 실납부금액이다. */
export const saleTargetSchema = z.object({
  order_item_id: z.number(),
  order_id: z.string(),
  approve_no: z.string().nullable(),
  student_name: z.string().nullable(),
  item_name: z.string(),
  paid_at: z.string().nullable(),
  paid_amount: z.number(),
  cancelled: z.boolean(),
});

/**
 * 맞는 주문을 SALE_TARGET_LIMIT 건까지 싣는다. 한 주문의 줄은 함께 나오므로 주문의 실납부금액은 줄의 합이다.
 * truncated 는 맞는 주문이 한도보다 더 있어 뒤를 자른 경우다.
 */
export const saleTargetListSchema = z.object({
  items: z.array(saleTargetSchema),
  truncated: z.boolean(),
});

/** 비우면 DB 함수가 "관리자"로 저장한다(REV-05#2.4). */
const processorName = z.string().trim().optional();

const amount = z
  .number({ error: ADJUST_INPUT_MESSAGE })
  .int(ADJUST_INPUT_MESSAGE)
  .min(0, ADJUST_INPUT_MESSAGE);

export const saleAdjustmentBody = z.object({
  orderItemId: z.number().int().positive(),
  type: adjustType,
  /** 조정 창을 열 때 본 결제 금액. 그 사이 바뀌었으면 서버가 거절한다. */
  beforeAmount: amount,
  afterAmount: amount,
  detail: z
    .string({ error: ADJUST_INPUT_MESSAGE })
    .trim()
    .min(1, ADJUST_INPUT_MESSAGE),
  processorName,
});

const CANCEL_DETAIL_MESSAGE = "세부 내용을 입력해주세요.";

export const saleCancellationBody = z.object({
  orderId: z.string().min(1),
  type: adjustType,
  detail: z
    .string({ error: CANCEL_DETAIL_MESSAGE })
    .trim()
    .min(1, CANCEL_DETAIL_MESSAGE),
  processorName,
  /** 고객 환불이 필요하면 승인 상태의 연계 환불 신청을 함께 만든다(REV-05#6). */
  refundNeeded: z.boolean(),
});

/** 저장한 매출취소 한 건(sale_cancellations 행). */
export const saleCancellationSchema = z.object({
  order_id: z.string(),
  amount: z.number(),
  cancel_type: adjustType,
  detail: z.string(),
  processor_name: z.string(),
  created_at: z.string(),
  refund_request_id: z.number().nullable(),
});

/** 저장한 조정 한 건(sale_adjustments 행). */
export const saleAdjustmentSchema = z.object({
  id: z.number(),
  order_id: z.string(),
  order_item_id: z.number(),
  adjust_type: adjustType,
  before_paid: z.number(),
  after_paid: z.number(),
  detail: z.string(),
  processor_name: z.string(),
  created_at: z.string(),
});

/** 명단의 수강자명. 학생이 없는 주문은 null 이다. */
const studentName = z.string().nullable();

/** 조정 등록 명단(REV-05#7). 번호와 차액은 화면이 센다. */
export const saleAdjustmentListSchema = z.object({
  items: z.array(
    saleAdjustmentSchema
      .omit({ order_item_id: true })
      .extend({ student_name: studentName }),
  ),
});

/** 매출 취소 명단(REV-05#8). */
export const saleCancellationListSchema = z.object({
  items: z.array(
    saleCancellationSchema
      .omit({ refund_request_id: true })
      .extend({ student_name: studentName, approve_no: z.string().nullable() }),
  ),
});
