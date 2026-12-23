// 매출 화면 "상품별" 드롭다운 API 계약(GET /api/admin/revenue/services). 서버(apps/api/_routes/admin/revenue-services.ts)가 이 모양으로 돌려준다.
// 구 화면의 서비스 탭은 없앴고(REV-01#3.2) 이 목록은 "상품별" 드롭다운(REV-01#3.1)이 쓸 때까지 쓰는 화면이 없다.

import { z } from "zod";

export type RevenueServices = z.output<typeof revenueServicesSchema>;

/** 활성 상품의 service_key 를 중복 없이 { key, label } 로 준다. */
export const revenueServicesSchema = z.object({
  items: z.array(z.object({ key: z.string(), label: z.string() })),
});
