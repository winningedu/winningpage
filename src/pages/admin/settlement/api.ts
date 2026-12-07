// 일일 정산과 월별 정산 화면의 HTTP 호출(/api/admin/settlements). 응답은 shared/revenue/settlement.ts 스키마로 검증한다.

import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/http/client";
import {
  type SettlementDailyQuery,
  settlementBadgeSchema,
  settlementDailyResponseSchema,
  settlementDaySchema,
  settlementMonthlyResponseSchema,
} from "../../../../shared/revenue/settlement.js";

const BASE = "admin/settlements";

export const settlementKeys = {
  all: ["admin", "settlements"] as const,
  daily: (filters: SettlementDailyQuery) =>
    [...settlementKeys.all, "daily", filters] as const,
  monthly: () => [...settlementKeys.all, "monthly"] as const,
  badge: () => [...settlementKeys.all, "badge"] as const,
};

export const settlementDailyQuery = (filters: SettlementDailyQuery) =>
  queryOptions({
    queryKey: settlementKeys.daily(filters),
    queryFn: async ({ signal }) =>
      (
        await api
          .get(`${BASE}/daily`, { signal, searchParams: { ...filters } })
          .json(settlementDailyResponseSchema)
      ).items,
  });
