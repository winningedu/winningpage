// 매출조정과 매출취소(REV-05)의 HTTP 호출. 계약은 shared/sales-adjustment/contract.ts, 서버는 /api/admin/sales-adjustments 다.

import { type QueryClient, queryOptions } from "@tanstack/react-query";
import {
  type SaleAdjustmentBody,
  type SaleCancellationBody,
  saleAdjustmentListSchema,
  saleAdjustmentSchema,
  saleCancellationListSchema,
  saleCancellationSchema,
  saleTargetListSchema,
} from "#shared/sales-adjustment/contract.js";
import { api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";
import { revenueKey } from "@/pages/admin/revenue/api";
import { refundKeys } from "@/pages/admin/revenue/refundApi";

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

/** 저장한 뒤 대상, 명단, 매출, 환불 신청 목록을 다시 읽는다. */
export const refreshSales = (client: QueryClient) =>
  Promise.all(
    [saleAdjustKeys.all, revenueKey, refundKeys.all].map((queryKey) =>
      client.invalidateQueries({ queryKey }),
    ),
  );

/** 조정 등록 명단(REV-05#7). */
export const saleAdjustmentsQuery = queryOptions({
  queryKey: [...saleAdjustKeys.all, "adjustments"],
  queryFn: async ({ signal }) =>
    (await api.get(BASE, { signal }).json(saleAdjustmentListSchema)).items,
});

/** 매출 취소 명단(REV-05#8). */
export const saleCancellationsQuery = queryOptions({
  queryKey: [...saleAdjustKeys.all, "cancellations"],
  queryFn: async ({ signal }) =>
    (
      await api
        .get(`${BASE}/cancellations`, { signal })
        .json(saleCancellationListSchema)
    ).items,
});

const adjustKey = idempotencyKey();

export async function createSaleAdjustment(body: SaleAdjustmentBody) {
  const call = adjustKey.start(BASE, body);
  const row = await api
    .post(BASE, { json: body, headers: call.headers })
    .json(saleAdjustmentSchema);
  call.done();
  return row;
}

const cancelKey = idempotencyKey();

export async function createSaleCancellation(body: SaleCancellationBody) {
  const path = `${BASE}/cancellations`;
  const call = cancelKey.start(path, body);
  const row = await api
    .post(path, { json: body, headers: call.headers })
    .json(saleCancellationSchema);
  call.done();
  return row;
}
