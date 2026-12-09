// 수동처리 카드 환불. 예약으로 잡은 processing 줄을 토스 결제취소로 돌려주고 확정 함수로 닫는다(REV-01-2#5, #9).
// 토스를 부르기 전에 결제 조회로 이 창 키 꼬리표([mr:<창 키>])가 붙은 취소가 이미 있는지 본다. 있으면 취소를 다시 보내지 않고 그 취소로 확정한다(이어받기).
// 결제사가 분명히 거절하면(재시도로 바뀌지 않는 4xx) 줄을 실패로 닫고, 결과를 알 수 없으면(5xx, 시간 초과, 네트워크) 줄을 처리 중으로 두고 다시 보내라고 알린다.

import { COMPLETE_REFUND_CODE } from "../../../shared/payment/complete-refund.js";
import {
  MANUAL_REFUND_CODE,
  manualRefundRowSchema,
  manualRefundStoredRowSchema,
} from "../../../shared/refund/manual.js";
import type { Json } from "../../../src/types/database.types.js";
import {
  buildTaggedCancelBody,
  findTaggedCancel,
  isVirtualAccountPayment,
  TOSS_PAYMENT_QUERY_URL,
  type TossPaymentLookup,
} from "../../_routes/payment/complete-refund.js";
import { ProblemError } from "../hono/problem.js";
import { getEnv } from "../supabaseAdmin.js";
import { tossFetch } from "../tossFetch.js";
import { manualRpc, throwManualRpcError } from "./manualRpc.js";

export interface ManualCardInput {
  orderId: string;
  windowKey: string;
  amount: number;
  reason: string;
  refundAccount:
    | { bank: string; accountNumber: string; holder: string }
    | undefined;
}

interface OrderRead {
  from: (table: "orders") => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: string,
      ) => {
        maybeSingle: () => PromiseLike<{
          data: { payment_key: string | null; raw: unknown } | null;
          error: unknown;
        }>;
      };
    };
  };
}

const dbRowSchema = manualRefundRowSchema.omit({ source: true });

// 재시도로 바뀔 수 있는 4xx. 그 밖의 4xx 는 결제사가 분명히 거절한 것이다.
const RETRYABLE_CLIENT_STATUS = new Set([408, 429]);

// 결제사가 이미 이 취소를 처리 중이거나 결과를 알 수 없다고 답하는 코드. 4xx 여도 거절이 아니라 결과 불명으로 본다.
const IN_PROGRESS_TOSS_CODES = new Set([
  "IDEMPOTENT_REQUEST_PROCESSING",
  "ALREADY_REFUNDING_PAYMENT",
  "PROVIDER_ERROR",
  "ALREADY_PROCESSING_REQUEST",
]);

const unknownOutcome = (message: string) =>
  new ProblemError(502, message, MANUAL_REFUND_CODE.TOSS_OUTCOME_UNKNOWN);

// 처리 중으로 남은 줄을 저장된 내용 그대로 다시 보낸다. 같은 창 키라 토스 Idempotency-Key 가 같고, 이미 이 창의 취소가 있으면 취소를 다시 보내지 않고 그 취소로 확정한다.
export async function resumeManualCardRefund(
  clients: { admin: unknown; user: unknown },
  windowKey: string,
) {
  const { data, error } = await manualRpc(
    clients.user,
    "fn_manual_refund_resume",
    { p_window_key: windowKey },
  );
  if (error) throwManualRpcError(error);
  const row = manualRefundStoredRowSchema.parse(data);
  return completeManualCardRefund(clients, {
    orderId: row.order_id,
    windowKey,
    amount: row.amount,
    reason: row.reason,
    refundAccount:
      row.refund_bank && row.refund_account && row.refund_holder
        ? {
            bank: row.refund_bank,
            accountNumber: row.refund_account,
            holder: row.refund_holder,
          }
        : undefined,
  });
}

export async function completeManualCardRefund(
  clients: { admin: unknown; user: unknown },
  input: ManualCardInput,
) {
  const { user } = clients;
  const tag = `[mr:${input.windowKey}]`;

  // 토스 취소 요청의 답을 줄에 남긴다. 실패로 닫기 전에 결제사가 아직 처리 중인지 보는 데 쓴다. 남기지 못해도 환불 흐름은 이어 간다.
  const recordReply = async (reply: Record<string, Json>) => {
    const { error } = await manualRpc(user, "fn_manual_refund_record_reply", {
      p_window_key: input.windowKey,
      p_reply: reply,
    });
    if (error)
      console.error(
        "fn_manual_refund_record_reply 실패:",
        input.windowKey,
        error,
      );
  };

  // 결제사가 거절해 돈이 움직이지 않았을 때 줄을 실패로 닫는다. 닫기에 실패해도 먼저 난 거절을 알린다.
  const closeAsFailed = async () => {
    const { error } = await manualRpc(user, "fn_manual_refund_fail", {
      p_window_key: input.windowKey,
    });
    if (error)
      console.error("fn_manual_refund_fail 실패:", input.windowKey, error);
  };

  const { data: order, error: orderError } = await (clients.admin as OrderRead)
    .from("orders")
    .select("payment_key, raw")
    .eq("id", input.orderId)
    .maybeSingle();
  if (orderError || !order) {
    throw new ProblemError(
      404,
      "주문을 찾을 수 없습니다.",
      COMPLETE_REFUND_CODE.ORDER_NOT_FOUND,
    );
  }

  const paymentKey = String(order.payment_key ?? "").trim();
  if (!paymentKey) {
    await closeAsFailed();
    throw new ProblemError(
      409,
      "결제 승인 키가 없어 토스 결제취소를 진행할 수 없습니다.",
      COMPLETE_REFUND_CODE.PAYMENT_KEY_MISSING,
    );
  }

  const secretKey = getEnv("TOSS_SECRET_KEY");
  if (!secretKey) {
    throw new ProblemError(
      500,
      "서버에 TOSS_SECRET_KEY 가 설정되지 않았습니다.",
      COMPLETE_REFUND_CODE.TOSS_SECRET_MISSING,
    );
  }
  const authorization = `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`;
  const paymentUrl = `${TOSS_PAYMENT_QUERY_URL}/${encodeURIComponent(paymentKey)}`;

  let lookup: TossPaymentLookup;
  try {
    const response = await tossFetch(paymentUrl, {
      headers: { Authorization: authorization },
    });
    lookup = await response.json();
    if (!response.ok) {
      console.error(
        "토스 수동처리 결제 조회 실패:",
        input.windowKey,
        response.status,
        lookup?.code,
      );
      throw unknownOutcome(
        lookup?.message || "토스 결제 조회에 실패했습니다. 다시 시도해 주세요.",
      );
    }
  } catch (error) {
    if (error instanceof ProblemError) throw error;
    throw unknownOutcome(
      "토스 결제 조회 결과를 받지 못했습니다. 다시 시도해 주세요.",
    );
  }

  let cancel: unknown = findTaggedCancel(lookup.cancels, tag);
  if (!cancel) {
    // 결제사에서 더 취소할 수 있는 잔액을 넘지 못한다(REV-01-2#5). 이미 이 창의 취소가 있으면 잔액은 그만큼 줄어 있으니 이 검사는 새 취소에만 건다.
    if (
      typeof lookup.balanceAmount === "number" &&
      input.amount > lookup.balanceAmount
    ) {
      await closeAsFailed();
      throw new ProblemError(
        409,
        `토스에서 취소할 수 있는 금액(${lookup.balanceAmount.toLocaleString("ko-KR")}원)보다 큰 금액입니다.`,
        MANUAL_REFUND_CODE.TOSS_BALANCE_EXCEEDED,
      );
    }

    const body = buildTaggedCancelBody(tag, {
      cancelReason: input.reason,
      cancelAmount: input.amount,
      isVirtualAccount: isVirtualAccountPayment(
        order.raw as Record<string, unknown> | null,
      ),
      refundBank: input.refundAccount?.bank ?? null,
      refundAccount: input.refundAccount?.accountNumber ?? null,
      refundHolder: input.refundAccount?.holder ?? null,
    });

    let status: number;
    let data: TossPaymentLookup;
    try {
      const response = await tossFetch(`${paymentUrl}/cancel`, {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
          "Idempotency-Key": `manual-refund-${input.windowKey}`,
        },
        body: JSON.stringify(body),
      });
      status = response.status;
      data = await response.json();
    } catch {
      throw unknownOutcome(
        "토스 결제취소 결과를 받지 못했습니다. 같은 내용으로 다시 시도해 주세요.",
      );
    }
    await recordReply({
      status,
      ...(typeof data?.code === "string" ? { code: data.code } : {}),
      ...(typeof data?.message === "string" && status >= 400
        ? { message: data.message }
        : {}),
    });

    if (
      status >= 500 ||
      RETRYABLE_CLIENT_STATUS.has(status) ||
      (status >= 400 && IN_PROGRESS_TOSS_CODES.has(String(data?.code)))
    ) {
      console.error(
        "토스 수동처리 결제취소 결과 불명:",
        input.windowKey,
        status,
        data?.code,
      );
      throw unknownOutcome(
        "토스 결제취소 결과를 알 수 없습니다. 같은 내용으로 다시 시도해 주세요.",
      );
    }
    if (status >= 400) {
      console.error("토스 수동처리 결제취소 실패:", input.windowKey, data);
      await closeAsFailed();
      throw new ProblemError(
        status,
        data?.message || "토스 결제취소에 실패했습니다.",
        COMPLETE_REFUND_CODE.TOSS_CANCEL_FAILED,
        typeof data?.code === "string" ? { tossCode: data.code } : undefined,
      );
    }
    cancel = findTaggedCancel(data.cancels, tag) ?? data;
  }

  // 토스 취소는 끝났다. 확정이 실패해도 줄은 처리 중으로 남아 같은 창 키로 다시 보내면 이 단계만 되풀이된다.
  const finalized = await manualRpc(user, "fn_manual_refund_finalize", {
    p_window_key: input.windowKey,
    p_toss_cancel: cancel as Json,
  });
  if (finalized.error) {
    console.error(
      "토스 취소 성공, fn_manual_refund_finalize 실패:",
      input.windowKey,
      finalized.error,
    );
    throwManualRpcError(finalized.error);
  }
  return dbRowSchema.parse(finalized.data);
}
