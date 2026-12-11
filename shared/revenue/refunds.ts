// 매출 화면 환불 카드의 원천 API 계약(GET /api/admin/revenue/refunds, 쿼리는 contract.ts 의 revenueQuery).
// 환불 처리 대장에 올라간 시각이 기간 안인 줄을 돌려준다.

import { z } from "zod";

export type RevenueRefund = z.output<typeof revenueRefundSchema>;

export type RevenueRefundsResponse = z.output<typeof revenueRefundsSchema>;

/** completed 는 돈이 나간 환불, cash_pending 은 아직 송금하지 않은 현금처리중, corrected 는 정정한 원래 줄과 음수 정정 줄(REV-04#8)이다. service_key 는 줄을 못 찾으면 null 이다. */
const revenueRefundSchema = z.object({
  order_id: z.string(),
  service_key: z.string().nullable(),
  status: z.enum(["completed", "cash_pending", "corrected"]),
  refund_amount: z.number(),
  // 대장에 올라간 시각(ISO Z). 차트와 전체 요약이 보는 사람의 시간대로 날을 자른다(REV-01#6.8).
  processed_at: z.string(),
});

export const revenueRefundsSchema = z.object({
  items: z.array(revenueRefundSchema),
});
