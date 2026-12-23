// 수동처리 환불의 기본 금액(REV-01-2#4). 화면용 견적 라우트와 환불을 보내는 라우트가 같은 계산을 쓴다.
// 요청일의 하루 첫 순간(결제한 회원의 시간대)을 기준 시각으로 fn_refund_quote 를 부르고, 최대 환불 금액(fn_manual_refund_context)으로 맞춘다.

import { dayStartUtc } from "@winning/core/time/day.js";
import {
  type ManualRefundQuote,
  manualRefundContextSchema,
} from "@winning/shared/refund/manual.js";
import { z } from "zod";
import { withdrawalRefundDueDate } from "#api/_lib/refund/dueDate.js";
import { throwManualRpcError } from "#api/_lib/refund/manualRpc.js";
import type { UserDb } from "#api/_lib/refund/types.js";

export interface ManualRefundQuoteInput {
  orderId: string;
  orderItemIds: number[] | undefined;
  /** 구성 일부만 환불할 때의 부여 id. 없으면 항목의 모든 구성이다. */
  grantIds?: string[] | undefined;
  requestDate: string;
}

const quoteRowsSchema = z.array(
  z.object({ refund_amount: z.number(), within_withdrawal: z.boolean() }),
);

// 이용권을 이미 거둔 항목(WC060)과 결제 상태가 paid 가 아닌 주문(WC006)은 환불 규정으로 돌려줄 금액이 없다. 0 으로 보고 사람이 금액을 조정하게 한다(REV-01-2#10).
const QUOTE_ZERO_CODES = new Set(["WC060", "WC006"]);

export async function manualRefundQuote(
  client: UserDb,
  input: ManualRefundQuoteInput,
): Promise<ManualRefundQuote> {
  const context = await client.rpc("fn_manual_refund_context", {
    p_order_id: input.orderId,
  });
  if (context.error) throwManualRpcError(context.error);
  const { payer_time_zone, max_refund } = manualRefundContextSchema
    .pick({ payer_time_zone: true, max_refund: true })
    .parse(context.data);
  if (!payer_time_zone) throwManualRpcError({ code: "WC146" });

  const quote = await client.rpc("fn_refund_quote", {
    p_order_id: input.orderId,
    ...(input.orderItemIds ? { p_order_item_ids: input.orderItemIds } : {}),
    ...(input.grantIds ? { p_grant_ids: input.grantIds } : {}),
    p_at: dayStartUtc(input.requestDate, payer_time_zone),
  });
  let calculated = 0;
  let withdrawal = false;
  if (quote.error) {
    if (!QUOTE_ZERO_CODES.has(quote.error.code))
      throwManualRpcError(quote.error);
  } else {
    const row = quoteRowsSchema.parse(quote.data)[0];
    calculated = row?.refund_amount ?? 0;
    withdrawal = row?.within_withdrawal ?? false;
  }

  const final = Math.min(calculated, max_refund);
  return {
    calculated,
    final,
    clamped_reason: calculated > max_refund ? "max" : null,
    max_refund,
    refund_due_date: withdrawal
      ? withdrawalRefundDueDate(input.requestDate)
      : null,
  };
}
