// 환불 신청 처리 화면의 HTTP 호출. 상태 전이와 현금 환급은 /api/admin/refund-requests, 카드 환불(토스 결제취소)은 /api/complete-refund 다.
// 돈과 환불 상태를 바꾸는 POST 는 Idempotency-Key 를 싣는다(@/lib/http/idempotency). 실패한 같은 요청은 같은 키, 성공 뒤에는 새 키다.

import { queryOptions } from "@tanstack/react-query";
import {
  type completeRefundBody,
  completeRefundResponse,
} from "@winning/shared/payment/complete-refund.js";
import {
  lateCompensationSentSchema,
  type RefundAmountInput,
  type RefundCardPaidOnBody,
  type RefundCashBody,
  type RefundCashCompleteBody,
  type RefundLateCompensationBody,
  type RefundLedgerCorrectBody,
  type RefundMemoBody,
  type RefundTransitionBody,
  refundBadgeSchema,
  refundCardPaidOnSchema,
  refundCashAccountSchema,
  refundCashExportSchema,
  refundCashPendingListSchema,
  refundCountsSchema,
  refundDetailSchema,
  refundLedgerCorrectionSchema,
  refundMemoSchema,
  refundRowSchema,
} from "@winning/shared/refund/contract.js";
import type { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";

type CardRefundAccount = z.input<typeof completeRefundBody>["account"];

const BASE = "admin/refund-requests";

export const refundKeys = {
  all: ["admin", "refund-requests"] as const,
  detail: (id: number) => [...refundKeys.all, "detail", id] as const,
  cashPending: () => [...refundKeys.all, "cash-pending"] as const,
  badge: () => [...refundKeys.all, "badge"] as const,
  counts: () => [...refundKeys.all, "counts"] as const,
  ledgerBadge: () => [...refundKeys.all, "ledger-badge"] as const,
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

// 전체 번호는 누를 때마다 새로 받는다. 서버가 열람을 접근 기록에 남기므로 캐시하지 않는다(REV-01#16.3).
export const fetchCashAccount = ({
  source,
  id,
}: {
  source: "request" | "manual";
  id: number;
}) =>
  api
    .get(`${BASE}/cash-pending/${source}/${id}/account`)
    .json(refundCashAccountSchema);

// 전체 계좌번호가 실린 내려받기 줄이다. 서버가 마스킹 해제로 남긴다.
export const fetchCashExport = async () =>
  (await api.get(`${BASE}/cash-pending/export`).json(refundCashExportSchema))
    .items;

export const refundBadgeQuery = queryOptions({
  queryKey: refundKeys.badge(),
  queryFn: async ({ signal }) =>
    (await api.get(`${BASE}/badge`, { signal }).json(refundBadgeSchema)).open,
});

/** 목록 맨 위 대기, 완료 상태 박스의 전체 건수(REV-02#3.4). */
export const refundCountsQuery = queryOptions({
  queryKey: refundKeys.counts(),
  queryFn: ({ signal }) =>
    api.get(`${BASE}/counts`, { signal }).json(refundCountsSchema),
});

/** 「환불 처리 대장」 메뉴 배지. 대장의 현금처리중 건수(REV-01#2). */
export const refundLedgerBadgeQuery = queryOptions({
  queryKey: refundKeys.ledgerBadge(),
  queryFn: async ({ signal }) =>
    (
      await api
        .get(`${BASE}/cash-pending/badge`, { signal })
        .json(refundBadgeSchema)
    ).open,
});

/** 관리자 메모 저장(REV-02-1#2). 값을 덮어쓰므로 Idempotency-Key 없이 다시 보내도 같다. */
export function saveRefundMemo(id: number, memo: string) {
  return api
    .patch(`${BASE}/${id}/memo`, { json: { memo } satisfies RefundMemoBody })
    .json(refundMemoSchema);
}

/** 카드 대금 낸 날 저장(REV-02#1.18). 값을 덮어쓰므로 Idempotency-Key 없이 다시 보내도 같다. */
export function saveCardPaidOn(id: number, date: string) {
  return api
    .patch(`${BASE}/${id}/card-paid-on`, {
      json: { date } satisfies RefundCardPaidOnBody,
    })
    .json(refundCardPaidOnSchema);
}

const lateCompensationKey = idempotencyKey();

/** 지연배상금 송금 기록(REV-02#1.18). 신청 하나에 한 번만 남는다. */
export async function sendLateCompensation(
  id: number,
  body: RefundLateCompensationBody,
) {
  const path = `${BASE}/${id}/late-compensation`;
  const call = lateCompensationKey.start(path, body);
  const result = await api
    .post(path, { json: body, headers: call.headers })
    .json(lateCompensationSentSchema);
  call.done();
  return result;
}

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

export function startCashRefund(id: number, body: RefundCashBody) {
  return post(cashKey, `${BASE}/${id}/cash`, body);
}

export function completeCashRefund(id: number, body: RefundCashCompleteBody) {
  return post(cashCompleteKey, `${BASE}/${id}/cash-complete`, body);
}

const correctKey = idempotencyKey();

/** 현금처리중 대장 줄 정정(REV-04#8). 줄은 원천(신청 또는 수동처리)과 id 로 가른다. */
export async function correctLedgerLine(
  source: "request" | "manual",
  id: number,
  body: RefundLedgerCorrectBody,
) {
  const path = `${BASE}/cash-pending/${source}/${id}/correct`;
  const call = correctKey.start(path, body);
  const result = await api
    .post(path, { json: body, headers: call.headers })
    .json(refundLedgerCorrectionSchema);
  call.done();
  return result;
}

const cardRefundKey = idempotencyKey();

/**
 * 카드 환불. 토스 결제취소가 성공해야만 완료로 바뀐다. 서버가 환불 건 id 로 토스 멱등 키를 고정하고,
 * 돈을 바꾸는 POST 라 Idempotency-Key 도 필수다(apps/api/_routes/payment/complete-refund.ts). 계약은 packages/shared/payment/complete-refund.ts 다.
 */
export async function completeCardRefund(
  refundRequestId: number,
  account?: CardRefundAccount,
  adjustment: RefundAmountInput = {},
) {
  const path = "complete-refund";
  const json = { refundRequestId, ...adjustment, ...(account && { account }) };
  const call = cardRefundKey.start(path, json);
  try {
    const result = await api
      .post(path, { json, headers: call.headers })
      .json(completeRefundResponse);
    call.done();
    return result;
  } catch (error) {
    // 서버는 5xx 도 끝난 결과로 24시간 저장해 같은 키에 그대로 돌려준다. 5xx 뒤의 다시 시도는 라우트를
    // 다시 돌려야 하므로(토스에 이미 있는 취소 조회, 환불 건 id 로 고정한 토스 멱등 키가 두 번째 줄이다)
    // 응답을 받았으면 키를 푼다. 응답을 못 받은 재전송(네트워크, 타임아웃)만 같은 키를 쓴다.
    if (error instanceof ApiError && error.status !== null) call.done();
    throw error;
  }
}
