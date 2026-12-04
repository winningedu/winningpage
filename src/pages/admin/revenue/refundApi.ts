// 환불 신청 처리 화면의 HTTP 호출. 상태 전이와 현금 환급은 /api/admin/refund-requests, 카드 환불(토스 결제취소)은 /api/complete-refund 다.
// 돈과 환불 상태를 바꾸는 POST 는 Idempotency-Key 를 싣는다(@/lib/http/idempotency). 실패한 같은 요청은 같은 키, 성공 뒤에는 새 키다.

import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";
import {
  type RefundCashCompleteBody,
  type RefundTransitionBody,
  refundBadgeSchema,
  refundCashPendingListSchema,
  refundDetailSchema,
  refundRowSchema,
} from "../../../../shared/refund/contract.js";

const BASE = "admin/refund-requests";

export const refundKeys = {
  all: ["admin", "refund-requests"] as const,
  detail: (id: number) => [...refundKeys.all, "detail", id] as const,
  cashPending: () => [...refundKeys.all, "cash-pending"] as const,
  badge: () => [...refundKeys.all, "badge"] as const,
};

export const refundDetailQuery = (id: number) =>
  queryOptions({
    queryKey: refundKeys.detail(id),
    gcTime: 0,
    queryFn: ({ signal }) =>
      api.get(`${BASE}/${id}`, { signal }).json(refundDetailSchema),
  });

export const refundCashPendingQuery = queryOptions({
  queryKey: refundKeys.cashPending(),
  gcTime: 0,
  queryFn: async ({ signal }) =>
    (
      await api
        .get(`${BASE}/cash-pending`, { signal })
        .json(refundCashPendingListSchema)
    ).items,
});

export const refundBadgeQuery = queryOptions({
  queryKey: refundKeys.badge(),
  queryFn: async ({ signal }) =>
    (await api.get(`${BASE}/badge`, { signal }).json(refundBadgeSchema)).open,
});

const transitionKey = idempotencyKey();
const cashKey = idempotencyKey();
const cashCompleteKey = idempotencyKey();

async function post(
  key: ReturnType<typeof idempotencyKey>,
  path: string,
  json: object,
) {
  const call = key.start(path, json);
  const result = await api
    .post(path, { json, headers: call.headers })
    .json(refundRowSchema);
  call.done();
  return result;
}

export function transitionRefund(id: number, body: RefundTransitionBody) {
  return post(transitionKey, `${BASE}/${id}/transition`, body);
}

export function startCashRefund(id: number) {
  return post(cashKey, `${BASE}/${id}/cash`, {});
}

export function completeCashRefund(id: number, body: RefundCashCompleteBody) {
  return post(cashCompleteKey, `${BASE}/${id}/cash-complete`, body);
}

// 응답 모양은 서버(api/_routes/complete-refund.ts)가 정한다. 화면은 성공 여부만 쓴다.
const cardRefundResultSchema = z.object({
  alreadyCompleted: z.boolean().optional(),
  refund: z.unknown().optional(),
});

/** 카드 환불. 토스 결제취소가 성공해야만 완료로 바뀐다. 서버가 환불 건 id 로 토스 멱등 키를 고정한다. */
export function completeCardRefund(refundRequestId: number) {
  return api
    .post("complete-refund", { json: { refundRequestId } })
    .json(cardRefundResultSchema);
}
