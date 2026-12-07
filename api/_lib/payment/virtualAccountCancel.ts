// 반려, 대체로 닫힌 주문에 발급된 미입금 가상계좌를 토스에서 취소해 반납한다(사용자 결정 2026-12-07).
// 토스 결제 취소 문서(read 2026-12-07): 입금 전에는 "일반 결제와 똑같이 취소하세요. refundReceiveAccount 파라미터를 추가할 필요 없습니다."
// "발급된 가상계좌의 입금 금액을 바꿀 수 없기 때문에 부분 취소가 불가능합니다." 그래서 cancelAmount 없이 전액 취소한다.
// 결과는 orders.raw 에 virtual_account_cancel(성공) 또는 virtual_account_cancel_error(실패)로 남긴다. 실패는 기록과 로그만 하고
// 호출부의 흐름(학부모의 반려, 대체, 웹훅 200)을 막지 않는다. 환불 신청은 만들지 않는다(돈이 들어오지 않았다).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Json } from "../../../src/types/database.types.js";
import { tossFetch } from "../tossFetch.js";

interface CancelTarget {
  orderId: string;
  paymentKey: string;
  raw: Record<string, unknown>;
  secretKey: string;
}

const TOSS_PAYMENT_URL = "https://api.tosspayments.com/v1/payments";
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
  return Object.hasOwn(marker, "virtual_account_cancel");
}
