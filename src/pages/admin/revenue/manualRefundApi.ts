// 수동처리 환불(REV-01-2 수동 모드)의 HTTP 호출. 계약은 shared/refund/manual.ts, 서버는 /api/admin/manual-refunds 다.
// 접수 POST 는 Idempotency-Key 를 싣는다(@/lib/http/idempotency). 서버가 5xx 도 끝난 결과로 저장하므로 응답을 받았으면 키를 풀어
// 다시 시도가 새 키를 쓴다. 창 키(windowKey)는 본문에 그대로 남아 서버가 토스에 이미 있는 취소를 이어받는다. 응답을 못 받은 재전송만 같은 키다.

import { queryOptions } from "@tanstack/react-query";
import type { RefundCashCompleteBody } from "#shared/refund/contract.js";
import {
  type ManualRefundCreateBody,
  manualRefundContextSchema,
  manualRefundQuoteSchema,
  manualRefundRowSchema,
  manualRefundStoredRowSchema,
} from "#shared/refund/manual.js";
import { ApiError, api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";

const BASE = "admin/manual-refunds";

const manualRefundKeys = {
  all: ["admin", "manual-refunds"] as const,
  context: (orderId: string) =>
    [...manualRefundKeys.all, "context", orderId] as const,
  stored: (windowKey: string) =>
    [...manualRefundKeys.all, "stored", windowKey] as const,
  quote: (params: {
    orderId: string;
    orderItemIds: number[];
    grantIds?: string[] | undefined;
    requestDate: string;
  }) => [...manualRefundKeys.all, "quote", params] as const,
};

/** 창이 열리는 순간 읽는 값. 열 때마다 새로 읽으므로 캐시를 두지 않는다. */
export const manualRefundContextQuery = (orderId: string) =>
  queryOptions({
    queryKey: manualRefundKeys.context(orderId),
    gcTime: 0,
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/context`, { searchParams: { orderId }, signal })
        .json(manualRefundContextSchema),
  });

/** 고른 항목과 요청일 기준의 기본 환불 금액. 항목이 없으면 orderItemIds 를 보내지 않는다. */
export const manualRefundQuoteQuery = (params: {
  orderId: string;
  orderItemIds: number[];
  grantIds?: string[] | undefined;
  requestDate: string;
}) =>
  queryOptions({
    queryKey: manualRefundKeys.quote(params),
    gcTime: 0,
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/quote`, {
          searchParams: {
            orderId: params.orderId,
            ...(params.orderItemIds.length > 0 && {
              orderItemIds: params.orderItemIds.join(","),
            }),
            ...(params.grantIds && { grantIds: params.grantIds.join(",") }),
            requestDate: params.requestDate,
          },
          signal,
        })
        .json(manualRefundQuoteSchema),
  });

/** 처리 중 줄에 저장된 내용(금액, 종류, 방법, 사유, 요청일). 창을 열 때마다 새로 읽는다. */
export const storedManualRefundQuery = (windowKey: string) =>
  queryOptions({
    queryKey: manualRefundKeys.stored(windowKey),
    gcTime: 0,
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/${windowKey}`, { signal })
        .json(manualRefundStoredRowSchema),
  });

const createKey = idempotencyKey();
const cashCompleteKey = idempotencyKey();

export async function createManualRefund(body: ManualRefundCreateBody) {
  const call = createKey.start(BASE, body);
  try {
    const result = await api
      .post(BASE, { json: body, headers: call.headers })
      .json(manualRefundRowSchema);
    call.done();
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status !== null) call.done();
    throw error;
  }
}

export async function completeManualCashRefund(
  id: number,
  body: RefundCashCompleteBody,
) {
  const path = `${BASE}/${id}/cash-complete`;
  const call = cashCompleteKey.start(path, body);
  const result = await api
    .post(path, { json: body, headers: call.headers })
    .json(manualRefundRowSchema);
  call.done();
  return result;
}

/** 처리 중 줄을 저장된 내용 그대로 다시 시도한다. 서버가 창 키로 결제사의 취소를 이어받으므로 Idempotency-Key 는 싣지 않는다. */
export function resumeManualRefund(windowKey: string) {
  return api.post(`${BASE}/${windowKey}/resume`).json(manualRefundRowSchema);
}

/** 결제사에서 이 창의 취소를 먼저 찾아 보고, 없다고 확인될 때만 서버가 실패로 닫는다. */
export function failManualRefundAfterLookup(windowKey: string) {
  return api
    .post(`${BASE}/${windowKey}/fail-after-lookup`)
    .json(manualRefundRowSchema);
}
