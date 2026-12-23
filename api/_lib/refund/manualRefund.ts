// 수동처리 환불 접수. 요청 지문과 금액 규칙, 예약 함수 호출을 한곳에 둔다.
// 같은 창 키의 재시도는 지문이 같으면 같은 줄로 돌아오고, 내용이 바뀌면 예약 함수가 WC141 로 거절한다.

import { createHash } from "node:crypto";
import {
  MANUAL_REFUND_METHOD_LABEL,
  type ManualRefundCreateBody,
  manualRefundRowSchema,
} from "@winning/shared/refund/manual.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { completeManualCardRefund } from "#api/_lib/refund/manualCard.js";
import { manualRefundQuote } from "#api/_lib/refund/manualQuote.js";
import { throwManualRpcError } from "#api/_lib/refund/manualRpc.js";
import type { UserDb } from "#api/_lib/refund/types.js";
import { normalizeAccountNumber } from "#api/_routes/payment/complete-refund.js";

interface FingerprintReader {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: string,
      ) => {
        maybeSingle: () => PromiseLike<{
          data: { request_fingerprint: string } | null;
          error: unknown;
        }>;
      };
    };
  };
}

// DB 행에서 쓰는 필드. 출처(source)는 응답을 만들 때 붙인다.
const dbRowSchema = manualRefundRowSchema.omit({ source: true });

export function manualRefundFingerprint(body: ManualRefundCreateBody): string {
  const account = body.refundAccount;
  return createHash("sha256")
    .update(
      JSON.stringify([
        body.orderId,
        body.amount,
        [...body.orderItemIds].sort((a, b) => a - b),
        body.kind,
        body.method,
        body.adjusted,
        body.reason,
        body.requestDate,
        account?.bank.trim() ?? null,
        normalizeAccountNumber(account?.accountNumber) || null,
        account?.holder.trim() ?? null,
        // 구성을 고르지 않은 요청의 지문은 그대로 둔다.
        ...(body.grantIds ? [[...body.grantIds].sort()] : []),
      ]),
    )
    .digest("hex");
}

// 이미 같은 내용으로 잡힌 창인지. 그렇다면 이어받기이므로 금액 규칙을 다시 보지 않는다(처음 접수 때 지났고, 그 줄이 최대 환불 금액을 줄여 놓았다).
async function isResume(
  admin: unknown,
  windowKey: string,
  fingerprint: string,
): Promise<boolean> {
  const { data, error } = await (admin as FingerprintReader)
    .from("manual_refunds")
    .select("request_fingerprint")
    .eq("window_key", windowKey)
    .maybeSingle();
  if (error) throw new Error("manual_refunds read failed");
  return data?.request_fingerprint === fingerprint;
}

/**
 * 금액 규칙(REV-01-2#4, #10)을 보고 예약 함수를 부른다. 매출조정이 아니면 금액은 견적의 최대 환불 금액으로 맞춘 값과 같아야 하고,
 * 매출조정이면 최대 환불 금액 이하라는 것만 예약 함수가 본다. 돌려주는 줄은 처음 접수한 줄이거나 이어받은 줄이다.
 */
export async function reserveManualRefund(
  clients: { admin: unknown; user: UserDb },
  body: ManualRefundCreateBody,
) {
  const fingerprint = manualRefundFingerprint(body);

  if (
    !body.adjusted &&
    !(await isResume(clients.admin, body.windowKey, fingerprint))
  ) {
    const quote = await manualRefundQuote(clients.user, {
      orderId: body.orderId,
      orderItemIds:
        body.orderItemIds.length > 0 ? body.orderItemIds : undefined,
      grantIds: body.grantIds,
      requestDate: body.requestDate,
    });
    if (body.amount !== quote.final) {
      throw new ProblemError(
        409,
        "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
        "WC144",
      );
    }
  }

  const account = body.refundAccount;
  const { data, error } = await clients.user.rpc("fn_manual_refund_reserve", {
    p_order_id: body.orderId,
    p_window_key: body.windowKey,
    p_amount: body.amount,
    p_reason: body.reason,
    p_request_date: body.requestDate,
    p_kind: body.kind,
    p_method: MANUAL_REFUND_METHOD_LABEL[body.method],
    p_order_item_ids: body.orderItemIds,
    p_adjusted: body.adjusted,
    // 생성 타입은 기본값 없는 text 인자를 string 으로만 적지만 함수는 null(계좌 없음)을 받는다.
    p_refund_bank: (account?.bank.trim() || null) as string,
    p_refund_account: (normalizeAccountNumber(account?.accountNumber) ||
      null) as string,
    p_refund_holder: (account?.holder.trim() || null) as string,
    p_fingerprint: fingerprint,
    ...(body.grantIds ? { p_grant_ids: body.grantIds } : {}),
  });
  if (error) throwManualRpcError(error);
  const row = dbRowSchema.parse(data);

  // 현금은 예약이 곧 현금처리중이다. 카드는 처리 중인 줄을 토스로 돌려준다. 같은 창이 이미 닫힌 줄은 그대로 돌려준다.
  if (row.status === "failed") throwManualRpcError({ code: "WC141" });
  if (row.status !== "processing") return row;
  return completeManualCardRefund(clients, {
    orderId: body.orderId,
    windowKey: body.windowKey,
    amount: body.amount,
    reason: body.reason,
    refundAccount: body.refundAccount,
  });
}
