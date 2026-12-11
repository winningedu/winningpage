// 매출조정과 매출취소(REV-05)의 HTTP 호출. 계약은 shared/sales-adjustment/contract.ts, 서버는 /api/admin/sales-adjustments 다.

import { queryOptions } from "@tanstack/react-query";
import { saleTargetListSchema } from "#shared/sales-adjustment/contract.js";
import { api } from "@/lib/http/client";

const BASE = "admin/sales-adjustments";

export const saleAdjustKeys = {
  all: ["admin", "sales-adjustments"] as const,
  targets: (q: string) => [...saleAdjustKeys.all, "targets", q] as const,
};

/** 대상 조회(REV-05#2). 검색어가 비면 읽지 않는다. */
export const saleTargetsQuery = (q: string) =>
  queryOptions({
    queryKey: saleAdjustKeys.targets(q),
    enabled: q !== "",
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await api
          .get(`${BASE}/targets`, { searchParams: { q }, signal })
          .json(saleTargetListSchema)
      ).items,
  });
