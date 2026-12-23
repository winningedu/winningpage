// 매출 및 결제 화면의 데이터 호출. 브라우저에서 supabase 를 직접 읽지 않고 /api/admin/revenue 로만 읽는다.

import { queryOptions } from "@tanstack/react-query";
import {
  type RevenueQueryInput,
  type RevenueRow,
  revenueItemContactSchema,
  revenueResponseSchema,
} from "@winning/shared/revenue/contract.js";
import { revenuePendingSchema } from "@winning/shared/revenue/pending.js";
import { revenueRefundsSchema } from "@winning/shared/revenue/refunds.js";
import { revenueSalesAdjustmentsSchema } from "@winning/shared/revenue/sales-adjustments.js";
import { revenueServicesSchema } from "@winning/shared/revenue/services.js";
import { api } from "@/lib/http/client";

export type { RevenueRow };

export const revenueKey = ["admin", "revenue"] as const;
export const revenueRowsKey = [...revenueKey, "rows"] as const;

/** from 포함, to 미포함인 UTC 순간(ISO Z)으로 기간 안의 행을 받는다. */
export function revenueRowsQuery(from: string, to: string) {
  return queryOptions({
    queryKey: [...revenueRowsKey, from, to],
    // 기간 키를 바꾸거나 화면에 다시 들어올 때 지난 행을 먼저 보이지 않는다.
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await api
          .get("admin/revenue", {
            searchParams: { from, to } satisfies RevenueQueryInput,
            signal,
          })
          .json(revenueResponseSchema)
      ).items,
  });
}

/** 같은 기간에 환불 처리 대장에 올라간 줄. 행과 함께 다시 읽도록 그 기간의 행 키 아래에 둔다. */
export function revenueRefundsQuery(from: string, to: string) {
  return queryOptions({
    queryKey: [...revenueRowsKey, from, to, "refunds"],
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await api
          .get("admin/revenue/refunds", {
            searchParams: { from, to } satisfies RevenueQueryInput,
            signal,
          })
          .json(revenueRefundsSchema)
      ).items,
  });
}

/** 같은 기간의 매출조정 장부와 매출취소 명단(REV-01#10.2). 행과 함께 다시 읽도록 그 기간의 행 키 아래에 둔다. */
export function revenueSalesAdjustmentsQuery(from: string, to: string) {
  return queryOptions({
    queryKey: [...revenueRowsKey, from, to, "sales-adjustments"],
    gcTime: 0,
    queryFn: ({ signal }) =>
      api
        .get("admin/revenue/sales-adjustments", {
          searchParams: { from, to } satisfies RevenueQueryInput,
          signal,
        })
        .json(revenueSalesAdjustmentsSchema),
  });
}

/** "상품별" 드롭다운의 이름. 분류(service_key)마다 정렬 순서가 가장 앞인 상품의 이름이다(REV-01#3.3). */
export const revenueServicesQuery = queryOptions({
  queryKey: [...revenueKey, "services"],
  queryFn: async ({ signal }) =>
    (
      await api
        .get("admin/revenue/services", { signal })
        .json(revenueServicesSchema)
    ).items,
});

export const revenuePendingQuery = queryOptions({
  queryKey: [...revenueKey, "pending"],
  queryFn: ({ signal }) =>
    api.get("admin/revenue/pending", { signal }).json(revenuePendingSchema),
});

/** 줄 하나의 가리지 않은 연락처(REV-01#16.3). 부를 때마다 접근 기록이 남아 열 때 한 번만 받고 남겨 두지 않는다. */
export function revenueItemContactQuery(orderItemId: number) {
  return queryOptions({
    queryKey: [...revenueKey, "contact", orderItemId],
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: ({ signal }) =>
      api
        .get(`admin/revenue/items/${orderItemId}`, { signal })
        .json(revenueItemContactSchema),
  });
}
