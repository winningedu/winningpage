// 결제한 사람(orders.user_id)에게 보내는 알림톡: 결제 자동 취소 안내(REV-02#1.14)와 환불 계좌 입력 요청(REV-02#1.15, REV-02-1#2.8).
// 받는 사람은 요청자가 아니라 결제한 사람이다. 학부모 결제 주문은 학부모, 학생이 결제한 주문은 학생이다.
// 알림은 돈이 이미 움직인 뒤의 후속이라 어떤 경우에도 던지지 않는다(결제와 환불 흐름을 막지 않는다). 로그에는 주문 id 와 사유만 적는다.
// 보낸 결과는 결제 자동 취소 안내에 한해 orders.payer_notice_state 에 남겨 마이페이지 결제 내역에 보인다(REV-02#1.16).

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendAndLog } from "#api/_lib/messaging/alimtalkSend.js";

interface Payer {
  profileId: string;
  name: string;
  phone: string | null;
  orderName: string;
  amount: number;
}

export type AutoCancelNoticeKind =
  | "canceled"
  | "refund_requested"
  | "refund_requested_account"
  | "virtual_account_canceled";

export type RefundAccountReason = "virtual_account_deposit" | "toss_rejected";

interface RequestRefundAccountInput {
  orderId: string;
  /** 없으면 주문 전액이다(자동 취소 실패 신청은 결제 전액을 돌려준다). */
  amount?: number | undefined;
  reason: RefundAccountReason;
  /** 같은 알림이 두 번 나가지 않게 하는 열쇠. 신청을 만들 때는 주문, 토스 거절은 거절 시각까지 넣는다. */
  dedupeKey: string;
}

const CANCEL_REASON =
  "결제 전에 주문이 종료되었습니다(학부모 반려 또는 다른 주문으로 변경).";

const REFUND_GUIDE: Record<AutoCancelNoticeKind, string> = {
  canceled: "결제하신 수단으로 전액 취소했습니다.",
  refund_requested:
    "환불 신청을 접수했습니다. 결제하신 수단으로 전액 돌려드립니다.",
  refund_requested_account:
    "환불 신청을 접수했습니다. 마이페이지에서 환불 받을 계좌를 입력해 주세요.",
  virtual_account_canceled:
    "입금 전이라 결제된 금액은 없습니다. 발급된 가상계좌로 입금하지 마세요.",
};

const ACCOUNT_REASON: Record<RefundAccountReason, string> = {
  virtual_account_deposit:
    "가상계좌로 입금하신 금액을 돌려드리기 위해서입니다.",
  toss_rejected: "입력하신 계좌의 계좌번호와 예금주가 일치하지 않습니다.",
};

function won(amount: number) {
  return `${amount.toLocaleString("ko-KR")}원`;
}

async function loadPayer(
  db: SupabaseClient,
  orderId: string,
): Promise<Payer | null> {
  const { data: order } = await db
    .from("orders")
    .select("id, order_name, amount, user_id")
    .eq("id", orderId)
    .maybeSingle();
  if (!order?.user_id || !order.order_name) return null;
  const { data: profile } = await db
    .from("profiles")
    .select("name, phone")
    .eq("id", order.user_id)
    .maybeSingle();
  if (!profile?.name) return null;
  return {
    profileId: String(order.user_id),
    name: String(profile.name),
    phone: profile.phone ?? null,
    orderName: String(order.order_name),
    amount: Number(order.amount),
  };
}

export async function notifyPayerAutoCanceled(
  db: SupabaseClient,
  orderId: string,
  kind: AutoCancelNoticeKind,
): Promise<void> {
  const label = `[payment] paymentAutoCanceled order=${orderId}`;
  try {
    const payer = await loadPayer(db, orderId);
    if (!payer) {
      console.warn(`${label} skipped reason=no_payer`);
      return;
    }
    const outcome = await sendAndLog({
      supabaseAdmin: db,
      templateKey: "paymentAutoCanceled",
      phone: payer.phone,
      profileId: payer.profileId,
      variables: {
        고객명: payer.name,
        주문명: payer.orderName,
        금액: won(payer.amount),
        취소사유: CANCEL_REASON,
        환불안내: REFUND_GUIDE[kind],
      },
      dedupeKey: `paymentAutoCanceled:${orderId}`,
      meta: { orderId, kind },
    });
    if (outcome.status === "skipped" && outcome.reason === "duplicate") return;
    const state =
      outcome.status === "sent"
        ? "sent"
        : outcome.status === "skipped"
          ? "no_phone"
          : "failed";
    if (state !== "sent") console.warn(`${label} state=${state}`);
    const { error } = await db
      .from("orders")
      .update({ payer_notice_state: state })
      .eq("id", orderId);
    if (error) console.error(`${label} state not saved`);
  } catch (error) {
    console.error(
      `${label} error`,
      error instanceof Error ? error.name : "unknown",
    );
  }
}

export async function requestRefundAccount(
  db: SupabaseClient,
  { orderId, amount, reason, dedupeKey }: RequestRefundAccountInput,
): Promise<void> {
  const label = `[payment] refundAccountRequest order=${orderId}`;
  try {
    const payer = await loadPayer(db, orderId);
    if (!payer) {
      console.warn(`${label} skipped reason=no_payer`);
      return;
    }
    const outcome = await sendAndLog({
      supabaseAdmin: db,
      templateKey: "refundAccountRequest",
      phone: payer.phone,
      profileId: payer.profileId,
      variables: {
        고객명: payer.name,
        주문명: payer.orderName,
        환불금액: won(amount ?? payer.amount),
        요청사유: ACCOUNT_REASON[reason],
      },
      dedupeKey,
      meta: { orderId, reason },
    });
    if (outcome.status !== "sent") {
      console.warn(`${label} not sent status=${outcome.status}`);
    }
  } catch (error) {
    console.error(
      `${label} error`,
      error instanceof Error ? error.name : "unknown",
    );
  }
}
