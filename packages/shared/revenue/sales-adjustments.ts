// 항목별 집계 요약의 매출조정, 매출취소 줄의 원천 API 계약(GET /api/admin/revenue/sales-adjustments, 쿼리는 contract.ts 의 revenueQuery).
// 조정 등록 명단과 매출 취소 명단에 올라간 시각이 기간 안인 줄을 돌려준다.

import { z } from "zod";

export type RevenueSalesAdjustments = z.output<
  typeof revenueSalesAdjustmentsSchema
>;

// service_key 는 그 줄 상품의 분류다. 화면의 상품별 드롭다운이 거른다(REV-01#3.5).
// cancellations 는 주문 줄마다 한 줄이고, 주문의 취소 금액을 실납부 비율로 나눈 몫이다. 건수는 order_id 로 센다.
export const revenueSalesAdjustmentsSchema = z.object({
  adjustments: z.array(
    z.object({
      service_key: z.string().nullable(),
      before_paid: z.number(),
      after_paid: z.number(),
    }),
  ),
  cancellations: z.array(
    z.object({
      order_id: z.string(),
      service_key: z.string().nullable(),
      amount: z.number(),
    }),
  ),
});
