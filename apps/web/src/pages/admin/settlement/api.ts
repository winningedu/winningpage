// 일일 정산과 월별 정산 화면의 HTTP 호출(/api/admin/settlements). 응답은 packages/shared/revenue/settlement.ts 스키마로 검증한다.

import { queryOptions } from "@tanstack/react-query";
import {
  type SettlementDailyQuery,
  settlementBadgeSchema,
  settlementDailyResponseSchema,
  settlementDaySchema,
  settlementMonthlyResponseSchema,
} from "@winning/shared/revenue/settlement.js";
import { api } from "@/lib/http/client";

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

export const settlementMonthlyQuery = queryOptions({
  queryKey: settlementKeys.monthly(),
  queryFn: async ({ signal }) =>
    (
      await api
        .get(`${BASE}/monthly`, { signal })
        .json(settlementMonthlyResponseSchema)
    ).items,
});

/** 미마감 일자 수. 메뉴 배지와 매출 대시보드 "일일정산 미마감 건"이 같은 키로 함께 쓴다(REV-01#2, #8). */
export const settlementBadgeQuery = queryOptions({
  queryKey: settlementKeys.badge(),
  queryFn: async ({ signal }) =>
    (await api.get(`${BASE}/badge`, { signal }).json(settlementBadgeSchema))
      .open,
});

/** 그 날을 마감한다(REV-06#4). 두 번째 마감은 서버가 409 로 막는다(날짜 기본 키라 같은 요청을 다시 보내도 기록이 둘이 되지 않는다). */
export function closeSettlement(date: string) {
  return api.post(`${BASE}/daily/${date}/close`).json(settlementDaySchema);
}
