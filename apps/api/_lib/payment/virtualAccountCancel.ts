// 반려, 대체로 닫힌 주문에 발급된 미입금 가상계좌를 토스에서 취소해 반납한다(사용자 결정 2026-12-07).
// 토스 결제 취소 문서(read 2026-12-07): 입금 전에는 "일반 결제와 똑같이 취소하세요. refundReceiveAccount 파라미터를 추가할 필요 없습니다."
// "발급된 가상계좌의 입금 금액을 바꿀 수 없기 때문에 부분 취소가 불가능합니다." 그래서 cancelAmount 없이 전액 취소한다.
// 결과는 orders.raw 에 virtual_account_cancel(성공) 또는 virtual_account_cancel_error(실패)로 남긴다. 실패는 기록과 로그만 하고
// 호출부의 흐름(학부모의 반려, 대체, 웹훅 200)을 막지 않는다. 환불 신청은 만들지 않는다(돈이 들어오지 않았다).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Json } from "@winning/core/db/database.types.js";
import { notifyPayerAutoCanceled } from "#api/_lib/payment/payerNotice.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";
import { tossFetch } from "#api/_lib/tossFetch.js";

interface CancelTarget {
  orderId: string;
  paymentKey: string;
  raw: Record<string, unknown>;
  secretKey: string;
}

const TOSS_PAYMENT_URL = "https://api.tosspayments.com/v1/payments";
const TOSS_PAYMENT_BY_ORDER_URL = `${TOSS_PAYMENT_URL}/orders`;
const CANCEL_REASON =
  "학부모가 반려하거나 대체한 신청의 가상계좌라 입금 전에 취소합니다.";

/** 취소가 성공하면 true. 토스 키는 주문 id 에서만 만들어 재시도가 같은 취소로 처리된다(멱등키 15일). */
export async function cancelUnpaidVirtualAccount(
  supabaseAdmin: SupabaseClient,
  { orderId, paymentKey, raw, secretKey }: CancelTarget,
): Promise<boolean> {
  let marker: Record<string, unknown>;
  if (paymentKey) {
    const auth = Buffer.from(`${secretKey}:`).toString("base64");
    const res = await tossFetch(
      `${TOSS_PAYMENT_URL}/${encodeURIComponent(paymentKey)}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `va-cancel-${orderId}`,
        },
        body: JSON.stringify({ cancelReason: CANCEL_REASON }),
      },
    );
    const body = (await res.json()) as Record<string, unknown>;
    marker = res.ok
      ? { virtual_account_cancel: { at: new Date().toISOString(), toss: body } }
      : {
          virtual_account_cancel_error: {
            at: new Date().toISOString(),
            tossCode: typeof body?.code === "string" ? body.code : null,
          },
        };
    if (!res.ok) {
      console.error("가상계좌 입금 전 취소 실패:", orderId, body);
    }
  } else {
    console.error("가상계좌 입금 전 취소에 paymentKey 가 없음:", orderId);
    marker = {
      virtual_account_cancel_error: {
        at: new Date().toISOString(),
        tossCode: null,
      },
    };
  }

  const { error } = await supabaseAdmin
    .from("orders")
    // 토스 응답 원본과 문자열로만 이뤄져 JSON-safe 다.
    .update({ raw: { ...raw, ...marker } as unknown as Json })
    .eq("id", orderId);
  if (error) {
    console.error("가상계좌 취소 기록 실패:", orderId, error);
  }
  const canceled = Object.hasOwn(marker, "virtual_account_cancel");
  // 취소한 것도 결제한 사람에게 알린다(REV-02#1.14). 알림은 던지지 않는다.
  if (canceled) {
    await notifyPayerAutoCanceled(
      supabaseAdmin,
      orderId,
      "virtual_account_canceled",
    );
  }
  return canceled;
}

/**
 * 학부모가 반려하거나 대체해 닫은 주문에 미입금 가상계좌가 발급돼 있으면 취소한다(반려, 대체 라우트가 RPC 성공 뒤 부른다).
 * 주문은 pending 일 때만 닫히므로(WC040) 가상계좌가 있는 경우는 승인 요청이 끊겨 주문에 반영되지 않은 때뿐이고, 그때는 결제 시작 표시
 * (payment_started_at)가 남아 있다. 표시가 없으면 토스를 부르지 않는다. 상태의 정본은 토스 조회다. 어떤 실패도 던지지 않는다(반려를 막지 않는다).
 */
export async function cancelVirtualAccountAfterClose(
  supabaseAdmin: SupabaseClient,
  orderId: string,
): Promise<void> {
  try {
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("id, payment_started_at, raw")
      .eq("id", orderId)
      .maybeSingle();
    if (error || !order) {
      console.error("가상계좌 취소 확인용 주문 조회 실패:", orderId, error);
      return;
    }
    if (!order.payment_started_at) return;

    const secretKey = getEnv("TOSS_SECRET_KEY");
    if (!secretKey) {
      console.error("가상계좌 취소 확인에 TOSS_SECRET_KEY 가 없음:", orderId);
      return;
    }
    const auth = Buffer.from(`${secretKey}:`).toString("base64");
    const res = await tossFetch(
      `${TOSS_PAYMENT_BY_ORDER_URL}/${encodeURIComponent(orderId)}`,
      { headers: { Authorization: `Basic ${auth}` } },
    );
    const payment = (await res.json()) as Record<string, unknown>;
    if (!res.ok || payment?.status !== "WAITING_FOR_DEPOSIT") return;

    const raw =
      order.raw && typeof order.raw === "object" && !Array.isArray(order.raw)
        ? (order.raw as Record<string, unknown>)
        : {};
    await cancelUnpaidVirtualAccount(supabaseAdmin, {
      orderId,
      paymentKey: String(payment.paymentKey ?? "").trim(),
      raw,
      secretKey,
    });
  } catch (cause) {
    console.error("가상계좌 취소 확인 실패:", orderId, cause);
  }
}
