// 반려, 대체로 닫힌 주문에 늦게 온 토스 승인을 돌려준다(사용자 결정 2026-12-07). 토스 웹훅(toss-webhook)과 결제 승인(confirm-payment)이 같이 쓴다.
// 카드, 간편결제, 계좌이체는 토스에서 전액 자동 취소하고(fn_record_auto_cancel), 취소가 안 되면 시스템 환불 신청을 연다(fn_open_auto_cancel_refund).
// 가상계좌 입금은 환불계좌 없이 취소할 수 없어 토스를 부르지 않고 계좌 없는 시스템 환불 신청을 연다.
// 토스의 오류 문구와 코드는 주문 기록과 로그에만 남긴다. 호출자는 결과 종류만 받아 고객에게 보일 말을 고른다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Json } from "@winning/core/db/database.types.js";
import {
  notifyPayerAutoCanceled,
  requestRefundAccount,
} from "#api/_lib/payment/payerNotice.js";
import { tossFetch } from "#api/_lib/tossFetch.js";

// 토스 결제 조회, 승인, 취소 응답 중 이 모듈이 읽는 필드.
export interface LateApprovalPayment {
  status?: string;
  paymentKey?: string;
  method?: string | null;
  approvedAt?: string | null;
  cancels?: unknown[] | null;
  virtualAccount?: unknown;
  code?: string;
}

export interface LateApprovalInput {
  orderId: string;
  approvalStatus: string;
  payment: LateApprovalPayment;
  secretKey: string;
}

export type LateApprovalOutcome =
  | { kind: "auto_canceled" }
  | { kind: "auto_cancel_failed" }
  | { kind: "late_deposit_refund" }
  | { kind: "refund_already_handled" }
  | { kind: "toss_query_failed" }
  | { kind: "permanent_db_error"; code: string | undefined };

// 학부모가 반려(fn_respond_enrollment)하거나 상품을 바꿔 대체(fn_parent_create_enrollment)한 주문의 승인축 값.
// 두 함수 모두 orders.status 를 canceled 로 함께 내리고, 이 두 값에서 다른 값으로 가는 경로는 없다(종결).
// requested 는 종결이 아니므로 자동 취소하지 않는다(학부모가 아직 수락할 수 있다).
export const APPROVAL_CLOSED = new Set(["rejected", "superseded"]);

// 늦은 승인 자동 취소. 토스 문서(read 2026-12-07):
//   결제 취소 POST /v1/payments/{paymentKey}/cancel, cancelAmount "값이 없으면 전액 취소됩니다."
//   멱등키 "멱등키는 처음 요청에 사용한 날부터 15일간 유효합니다." "같은 요청이 두 번 일어나도 실제로 요청이
//   이루어지지 않고 첫 번째 요청 응답과 같은 응답을 보내줍니다." 그래서 키는 주문 id 에서만 만든다, 웹훅 재전송과 결제 승인 경로가 같은 키를 쓴다.
//   취소가 거절되면(ALREADY_CANCELED_PAYMENT, NOT_CANCELABLE_PAYMENT, 5xx 모두) 결제를 다시 조회해 CANCELED 면 성공으로 기록한다.
const TOSS_PAYMENT_URL = "https://api.tosspayments.com/v1/payments";
const TOSS_PAYMENT_BY_ORDER_URL =
  "https://api.tosspayments.com/v1/payments/orders";
const AUTO_CANCEL_REASON =
  "학부모가 반려하거나 대체한 신청의 결제라 자동 취소합니다.";

function clean(value: unknown) {
  return String(value || "").trim();
}

function isVirtualAccountPayment(payment: LateApprovalPayment) {
  return payment.virtualAccount != null || payment.method === "가상계좌";
}

// fn_open_auto_cancel_refund 가 돌려준 신청 행의 금액. 없으면 알림이 주문 전액으로 채운다.
function openedAmount(row: unknown): number | undefined {
  const amount = (row as { amount?: unknown } | null)?.amount;
  return typeof amount === "number" ? amount : undefined;
}

function autoCancelIdempotencyKey(orderId: string) {
  return `auto-cancel-${orderId}`;
}

// SQLSTATE 23xxx(제약 위반) 또는 이 저장소가 쓰는 WCxxx(도메인 예외, sql/68, 69, 71)
// 는 재시도해도 결과가 같은 영구 오류다. 그 외(네트워크, 일시적 DB 장애)는 재시도로 풀릴 수 있다.
export function isPermanentDbError(
  error: { code?: string } | null | undefined,
) {
  const code = String(error?.code || "").trim();
  return /^23\d{3}$/.test(code) || /^WC\d{3}$/.test(code);
}

// 일시 오류(영구 오류가 아닌 DB 오류)는 던진다. 돈은 토스 멱등키로 다시 나가지 않으므로 호출자가 재시도를 부른다.
export async function refundLateApproval(
  supabaseAdmin: SupabaseClient,
  { orderId, approvalStatus, payment, secretKey }: LateApprovalInput,
): Promise<LateApprovalOutcome> {
  const auth = Buffer.from(`${secretKey}:`).toString("base64");

  // 실패 기록과 시스템 환불 신청(학부모 명의, 승인, 전액)을 한 트랜잭션 RPC 로 남긴다. 관리자가 환불처리(complete-refund)로 마친다.
  const openAutoCancelRefund = async (
    kind: "card_cancel_failed" | "virtual_account_deposit",
    reason: string,
    tossCode: string | null,
  ): Promise<LateApprovalOutcome> => {
    const { data: opened, error: openError } = await supabaseAdmin.rpc(
      "fn_open_auto_cancel_refund",
      {
        p_order_id: orderId,
        p_kind: kind,
        p_paid_at: payment.approvedAt ?? null,
        p_method: payment.method ?? null,
        p_payment_key: clean(payment.paymentKey) || null,
        p_failure: {
          at: new Date().toISOString(),
          reason,
          tossCode,
          // 가상계좌는 환불처리가 환불계좌를 실어 보내도록 주문 raw.virtualAccount 를 채운다(SQL 이 비어 있을 때만 쓴다).
          ...(kind === "virtual_account_deposit"
            ? { virtualAccount: payment.virtualAccount ?? null }
            : {}),
        },
      },
    );
    if (openError) {
      if (isPermanentDbError(openError)) {
        // 열린 환불 신청이 이미 있어 유일 인덱스에 걸린 경우는 주문 id 로 찾을 수 있게 따로 남긴다(알림 장치는 없다).
        if (openError.code === "23505") {
          console.error(
            "늦은 승인 시스템 환불 신청 중복(refund_requests_open_order_uniq):",
            orderId,
          );
        }
        console.error(
          "늦은 승인 영구 오류(자동 취소 실패 기록):",
          orderId,
          openError,
        );
        return { kind: "permanent_db_error", code: openError.code };
      }
      throw new Error(`fn_open_auto_cancel_refund 실패: ${openError.message}`);
    }
    console.error(
      "늦은 승인: 닫힌 주문의 결제라 시스템 환불 신청을 만들었다:",
      orderId,
      reason,
      tossCode,
    );
    // 결제한 사람에게 알린다(REV-02#1.14, 1.15). 기록이 끝난 뒤에만 보내고, 알림은 던지지 않는다.
    if (kind === "virtual_account_deposit") {
      await notifyPayerAutoCanceled(
        supabaseAdmin,
        orderId,
        "refund_requested_account",
      );
      await requestRefundAccount(supabaseAdmin, {
        orderId,
        amount: openedAmount(opened),
        reason: "virtual_account_deposit",
        dedupeKey: `refundAccountRequest:${orderId}:created`,
      });
      return { kind: "late_deposit_refund" };
    }
    await notifyPayerAutoCanceled(supabaseAdmin, orderId, "refund_requested");
    return { kind: "auto_cancel_failed" };
  };

  // 가상계좌 입금은 환불계좌 없이 취소할 수 없다(토스 결제 취소 문서, read 2026-12-07: "구매자가 가상계좌에 입금한 후에 결제를
  // 취소하려면 환불을 위해 구매자의 환불계좌 정보가 필요합니다."). 토스를 부르지 않고 계좌 없는 시스템 환불 신청을 만든다.
  // 학부모가 마이페이지에서 계좌를 넣으면 관리자가 환불처리로 마친다.
  if (isVirtualAccountPayment(payment)) {
    return openAutoCancelRefund(
      "virtual_account_deposit",
      "virtual_account_deposit",
      null,
    );
  }
  const paymentKey = clean(payment.paymentKey);
  if (!paymentKey) {
    console.error("늦은 승인 자동 취소에 paymentKey 가 없음:", orderId);
    return openAutoCancelRefund(
      "card_cancel_failed",
      "payment_key_missing",
      null,
    );
  }
  // 이미 토스 거절이 기록됐거나 현금으로 돌려준 시스템 환불 신청이 있으면 토스 취소를 내보내지 않는다(카드 이중 환불 방지).
  // 판정 RPC 오류는 던져 재시도를 부른다(취소가 나가기 전이라 안전하다).
  const { data: blocked, error: blockedError } = await supabaseAdmin.rpc(
    "fn_late_cancel_blocked",
    { p_order_id: orderId },
  );
  if (blockedError) {
    throw new Error(`fn_late_cancel_blocked 실패: ${blockedError.message}`);
  }
  if (blocked === true) {
    console.error(
      "늦은 승인: 이미 처리된 환불이 있어 토스 취소를 건너뛴다:",
      orderId,
    );
    return { kind: "refund_already_handled" };
  }
  const cancelRes = await tossFetch(
    `${TOSS_PAYMENT_URL}/${encodeURIComponent(paymentKey)}/cancel`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
        "Idempotency-Key": autoCancelIdempotencyKey(orderId),
      },
      body: JSON.stringify({ cancelReason: AUTO_CANCEL_REASON }),
    },
  );
  let cancelData = (await cancelRes.json()) as LateApprovalPayment;
  if (!cancelRes.ok) {
    console.error("늦은 승인 자동 취소 실패:", orderId, cancelData);
    // 실패로 남기기 전에 결제를 다시 조회한다. 토스 FAQ(read 2026-12-07): NOT_CANCELABLE_PAYMENT 는 이미 취소된 결제에도 온다,
    // 타임아웃이나 5xx 도 실제로는 처리됐을 수 있어 조회로 확인하라고 한다. 이미 CANCELED 면 성공으로 기록한다.
    const recheckRes = await tossFetch(
      `${TOSS_PAYMENT_BY_ORDER_URL}/${encodeURIComponent(orderId)}`,
      { headers: { Authorization: `Basic ${auth}` } },
    );
    const recheck = (await recheckRes.json()) as LateApprovalPayment;
    if (!recheckRes.ok) return { kind: "toss_query_failed" };
    if (clean(recheck.status) !== "CANCELED") {
      return openAutoCancelRefund(
        "card_cancel_failed",
        "toss_cancel_failed",
        cancelData?.code ?? null,
      );
    }
    cancelData = recheck;
  }
  const autoCancel = {
    at: new Date().toISOString(),
    reason: `approval_${approvalStatus}`,
    toss: cancelData,
  };
  console.info(
    "늦은 승인: 반려, 대체 주문의 결제를 자동 취소했다:",
    orderId,
    autoCancel.reason,
  );
  // 주문 기록(status canceled, raw.auto_cancel, 결제일)과 환불 처리 대장의 처리완료 행(카드취소, 처리자 시스템)을 한 트랜잭션으로 남긴다.
  // 대장의 결제사 거래번호는 취소 항목의 transactionKey 라 마지막 취소 항목을 따로 넘긴다(응답에 cancels 가 없으면 응답 전체).
  const cancels = Array.isArray(cancelData.cancels) ? cancelData.cancels : [];
  const { error: recordError } = await supabaseAdmin.rpc(
    "fn_record_auto_cancel",
    {
      p_order_id: orderId,
      p_paid_at: payment.approvedAt ?? null,
      p_method: payment.method ?? null,
      // 토스 취소 응답 원본이라 JSON-safe 다.
      p_cancel: (cancels.at(-1) ?? cancelData) as unknown as Json,
      p_auto_cancel: autoCancel as unknown as Json,
    },
  );
  if (recordError) {
    // 돈은 이미 돌아갔다. 영구 오류는 로그만 남긴다. 일시 오류는 던져 재시도를 부른다(취소는 같은 멱등키라 다시 나가지 않는다).
    if (isPermanentDbError(recordError)) {
      console.error(
        "늦은 승인 영구 오류(자동 취소 기록):",
        orderId,
        recordError,
      );
      return { kind: "permanent_db_error", code: recordError.code };
    }
    throw new Error(`fn_record_auto_cancel 실패: ${recordError.message}`);
  }
  await notifyPayerAutoCanceled(supabaseAdmin, orderId, "canceled");
  return { kind: "auto_canceled" };
}
