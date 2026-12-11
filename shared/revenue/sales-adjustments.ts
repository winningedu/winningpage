// 항목별 집계 요약의 매출조정, 매출취소 줄의 원천 API 계약(GET /api/admin/revenue/sales-adjustments, 쿼리는 contract.ts 의 revenueQuery).
// 조정 등록 명단과 매출 취소 명단에 올라간 시각이 기간 안인 줄을 돌려준다.

import { z } from "zod";

export type RevenueSalesAdjustments = z.output<
  typeof revenueSalesAdjustmentsSchema
>;

export const revenueSalesAdjustmentsSchema = z.object({
  adjustments: z.array(
    z.object({ before_paid: z.number(), after_paid: z.number() }),
  ),
  cancellations: z.array(z.object({ amount: z.number() })),
});
