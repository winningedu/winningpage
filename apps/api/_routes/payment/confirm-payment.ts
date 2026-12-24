// Vercel 서버리스 함수: 토스페이먼츠 결제 승인
//
// 브라우저(success 페이지)가 paymentKey/orderId/amount 를 보내면,
// 이 함수가 "시크릿 키"로 토스 승인 API를 호출한다.
// 시크릿 키는 절대 프론트에 두지 말고, 여기(서버 환경변수 TOSS_SECRET_KEY)에만 둔다.
//
// 필요 환경변수:
//   TOSS_SECRET_KEY                 (예: test_sk_xxxxxxxx)
//   결제-사용자 매핑/저장용 Supabase(필수, 미설정 시 토스 승인 호출 전에 500):
//   WINNING_SUPABASE_URL / SUPABASE_URL / VITE_SUPABASE_URL
//   SUPABASE_SECRET_KEY
//
// 하드닝 변경 요약(임무 d):
//   - 주문 조회에 approval_status/payment_key 를 포함시켜 승인 호출 전 게이트를
//     추가했다: 미승인(approval_status<>'approved') 409, refunded 409,
//     paid+동일 payment_key 는 재승인 호출 없이 200 멱등 응답, paid+다른 키는 409.
//     (sql/68 orders_approval_before_payment_check 의 "학부모 수락 전 결제 불가"
//     불변식을 API 층에서도 선반영한다, DB 는 최후 방어선일 뿐이다.)
//   - 토스 승인 응답이 ALREADY_PROCESSED_PAYMENT 계열이면 실패로 확정하지 않고
//     토스 결제 조회 API로 실제 상태를 다시 얻어 성공 경로에 합류시킨다(멱등
//     재시도 복구, apps/api/_routes/payment/toss-webhook.ts 의 상태-정본-재조회 패턴과 동일).
//   - 승인 후 최종 orders UPDATE 는 status 가 pending/failed 일 때만 적용되도록
//     가드하고(동시 웹훅 등 레이스로 이미 종결된 주문을 덮어쓰지 않는다), 갱신
//     실패나 영향 0행은 조용히 200 으로 삼키지 않고 500 + payment_key 로그로
//     드러낸다, 승인은 났는데 기록이 안 된 상태를 사용자가 "성공"으로 오인하지
//     않게 한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CONFIRM_PAYMENT_CODE,
  confirmPaymentBody,
  type confirmPaymentResponse,
} from "@winning/shared/payment/confirm-payment.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import {
  methodNotAllowed,
  ProblemError,
  qaBlocked,
} from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  APPROVAL_CLOSED,
  type LateApprovalPayment,
  refundLateApproval,
} from "#api/_lib/payment/lateApproval.js";
import { isTossTestKey } from "#api/_lib/payment/tossTestKey.js";
import { cancelUnpaidVirtualAccount } from "#api/_lib/payment/virtualAccountCancel.js";
import {
  type GrantProgramAccessOptions,
  grantProgramAccessForOrder,
} from "#api/_lib/programAccess.js";
import {
  isQaAccount,
  QA_ACCOUNT_RESTRICTED_CODE,
} from "#api/_lib/qaAccount.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";
import { tossFetch } from "#api/_lib/tossFetch.js";

// 토스 결제 승인(POST /v1/payments/confirm), 조회(GET .../orders/{orderId}) 두
// 응답 모두 이 라우트가 실제로 읽는 필드만 담는다. 실패 응답의 code/message도
// 같은 JSON 변수(`data`)로 받으므로 여기 포함한다.
interface GrantInput {
  orderId: string;
  userId: string;
  paidAt: string | null;
  restoreRevoked?: boolean;
}

interface CouponCheck {
  ok: boolean;
  coupon_id: string;
  reason: string;
}

interface TossPaymentData {
  status?: string;
  method?: string | null;
  code?: string;
  message?: string;
  [key: string]: unknown;
}

// orders 테이블 select("id, user_id, amount, status, approval_status,
// payment_key, paid_at, raw")의 결과 행 모양. supabase-js 클라이언트가
// 제네릭 타입 없이 생성돼 있어(createSupabaseAdmin) select 결과가 자동으로
// 좁혀지지 않는다, 아래에서 실제로 읽는 필드만 담는다.
interface OrderRecord {
  id: string;
  user_id: string | null;
  parent_profile_id: string | null;
  student_profile_id: string | null;
  approval_method: string;
  amount: number;
  status: string;
  approval_status: string;
  payment_key: string | null;
  paid_at: string | null;
  raw: TossPaymentData | null;
}

// fn_claim_order_payment 가 거절할 때 돌려주는 jsonb 의 모양.
interface ClaimRefusal {
  reason?: string;
  order_status?: string;
  approval_status?: string;
}

const CODE = CONFIRM_PAYMENT_CODE;

const TOSS_CONFIRM_URL = "https://api.tosspayments.com/v1/payments/confirm";
const TOSS_ORDER_QUERY_URL = "https://api.tosspayments.com/v1/payments/orders";

// orders.status 허용값: pending | paid | waiting_deposit | failed | canceled
//
// waiting_deposit 은 가상계좌 전용이다. 가상계좌는 승인 API가 성공해도 그건
// "계좌가 발급됐다"는 뜻일 뿐 돈이 들어온 게 아니다(토스 status =
// WAITING_FOR_DEPOSIT). 예전에는 이 경우에도 paid + paid_at=now() 를 찍어서
// 미입금 주문이 결제완료로 보였다. 실제 입금은 apps/api/_routes/payment/toss-webhook.ts 가 받아
// paid 로 전이시킨다.
const STATUS_PENDING = "pending";
const STATUS_PAID = "paid";
const STATUS_WAITING_DEPOSIT = "waiting_deposit";
// canceled 는 apps/api/_routes/payment/toss-webhook.ts 가 기록하는 종결 상태다(CANCELED/PARTIAL_CANCELED/
// EXPIRED). 취소된 주문에 승인 API를 재호출하면 "이미 처리된 결제" 에러가 돌아오고,
// 그 에러를 실패로 기록하면 canceled 이력이 failed 로 덮여 환불 정산에서 취소와
// 승인실패를 구분할 수 없게 된다. 그래서 호출 전에 끊는다.
// failed 는 종결로 취급하지 않는다, 토스 일시 장애(5xx)로도 찍히므로 재시도로
// 복구될 수 있어야 한다(실패 기록이 pending 만 덮으므로 재시도 자체는 안전하다).
const STATUS_CANCELED = "canceled";
const STATUS_FAILED = "failed";
// 토스 조회가 승인되지 않았다고 확정하는 상태. 이 상태면 결제 시작 표시를 지운다.
// PARTIAL_CANCELED 는 승인된 뒤 일부만 취소된 상태라 돈이 남아 있으므로 넣지 않는다(표시를 지우면 반려가 열린다).
const TERMINAL_TOSS_STATUSES = new Set(["CANCELED", "ABORTED", "EXPIRED"]);

// 토스 승인 API 가 "이 승인은 되지 않았다"고 분명히 알리는 오류 코드(카드, 계좌 거절, 한도, 카드 정보 오류).
// 이 밖의 4xx(ALREADY_PROCESSING_REQUEST, UNAPPROVED_ORDER_ID, PROVIDER_ERROR, NOT_FOUND_* 등)는 같은 주문의 다른 승인 요청이
// 아직 진행 중일 수 있어(탭 두 개, 키 두 개) 지우지 않는다. 그 경우 표시는 fn_order_payment_hold_interval(5분) 뒤 스스로 풀린다.
// 출처: https://docs.tosspayments.com/reference/error-codes "코어 API 결제 승인" 표, 2026-12-07 확인.
const TOSS_NOT_APPROVED_CODES = new Set([
  "REJECT_CARD_COMPANY",
  "REJECT_CARD_PAYMENT",
  "REJECT_ACCOUNT_PAYMENT",
  "INVALID_REJECT_CARD",
  "INVALID_CARD_NUMBER",
  "INVALID_CARD_EXPIRATION",
  "INVALID_STOPPED_CARD",
  "INVALID_CARD_LOST_OR_STOLEN",
  "BELOW_MINIMUM_AMOUNT",
  "EXCEED_MAX_AMOUNT",
  "EXCEED_MAX_PAYMENT_AMOUNT",
  "EXCEED_MAX_DAILY_PAYMENT_COUNT",
  "EXCEED_MAX_MONTHLY_PAYMENT_AMOUNT",
  "EXCEED_MAX_ONE_DAY_AMOUNT",
  "EXCEED_MAX_CARD_INSTALLMENT_PLAN",
]);
// refunded 는 fn_complete_refund 로만 도달하는 종결 상태다(웹훅/토스 응답으로는
// 오지 않는다). 재승인 호출을 걸어 부활을 막는다, DB 트리거(sql/71 WC039)가
// orders.status 를 refunded 에서 되돌리는 UPDATE 자체를 막는 이중 방어선이다.
const STATUS_REFUNDED = "refunded";
const APPROVAL_APPROVED = "approved";
// orders.approval_method. consent_only 는 학부모가 결제 없이 동의만 한 주문이라 학생만 결제한다(fn_consent_enrollment).
const APPROVAL_METHOD_CONSENT_ONLY = "consent_only";
const APPROVAL_METHOD_SELF = "self";

// 토스 "이미 처리된 결제" 계열 오류 코드. 정확한 코드명이 SDK 버전에 따라
// 갈릴 수 있어 접두어로도 잡는다, 이 경우는 우리 쪽 실패가 아니라 이전 시도가
// 이미 토스 승인을 받았다는 뜻이므로 실패 확정 대신 조회로 되돌아가야 한다.
function isAlreadyProcessedTossError(code: unknown) {
  const value = clean(code);
  return (
    value === "ALREADY_PROCESSED_PAYMENT" ||
    value.startsWith("ALREADY_PROCESSED")
  );
}

function clean(value: unknown) {
  return String(value || "").trim();
}

// 부여를 시도조차 하지 않은 경우의 응답 형태. grantProgramAccessForOrder 의
// 반환 형태와 같게 유지해서 프런트(apps/web/src/pages/PaymentSuccess.jsx)가 한 가지
// 모양만 보게 한다.
function accessNotAttempted(reason: string) {
  return {
    ok: false,
    granted: [],
    serviceKeys: [],
    skipped: [],
    error: reason,
  };
}

// 즉시 입장 모델(사용자 확정): 돈이 들어온 주문은 승인 직후 권한을 준다.
// 부여 실패가 결제 승인을 되돌리면 안 되므로(승인은 이미 났다) 로그만 남기고
// 결제 성공 응답을 유지한다. 대신 실패 사실은 응답 access 필드로 드러낸다, // 그래야 사용자가 '프로그램 시작하기' 대신 문의 안내를 보고, 운영자가 로그로
// 복구할 수 있다. 성공 페이지를 새로고침하면 멱등 upsert 로 자동 재시도된다.
async function grantAndLog(
  supabaseAdmin: SupabaseClient,
  { orderId, userId, paidAt, restoreRevoked }: GrantInput,
) {
  const access = await grantProgramAccessForOrder(supabaseAdmin, {
    orderId,
    userId,
    paidAt,
    restoreRevoked,
  } as GrantProgramAccessOptions);
  if (!access.ok) {
    console.error("program_access grant failed:", orderId, access.error);
  } else {
    // 원장(program_access_grants)에 실제로 새로 들어간 행 수. 0 이면 멱등
    // 재호출(이미 부여됨)이라는 뜻이고, granted 는 그래도 살아있는 program_key
    // 를 돌려준다, 새로고침으로 CTA 가 사라지지 않는다(sql/64 8)절 6단계).
    console.log(
      "program_access granted:",
      orderId,
      access.granted,
      `ledger_inserted=${access.ledgerInserted ?? 0}`,
    );
  }
  return access;
}

// 멱등 재응답 경로의 재부여는 주문 소유자 본인만 트리거할 수 있어야 한다.
//
// 왜 여기만 인증을 거는가
//   이 엔드포인트는 결제 승인 자체를 위해 열려 있어야 한다(승인의 근거는 토스
//   승인 API 응답이고, 비회원 결제도 승인은 되어야 한다). 그런데 "이미 paid 인
//   주문"으로 들어오면 토스 호출도 금액 비교도 없이 곧장 권한 부여가 실행된다, //   성공 URL 을 북마크에서 다시 열거나 orderId 하나만 아는 요청 한 번으로 남의
//   권한 상태를 되돌릴 수 있다는 뜻이다. 그래서 "새 승인"에는 인증을 걸지 않고
//   (근거가 토스에 있다) "재부여"에만 소유자 확인을 건다.
//   프런트는 이미 세션 토큰을 실어 보낸다(apps/web/src/pages/PaymentSuccess.jsx:236-240).
//   Hono 로 옮긴 뒤에는 모든 승인 요청이 로그인을 요구하므로(user 미들웨어) 소유자 확인은 로그인한 사용자 id 와 주문의 user_id 비교다.
function isOrderOwner(userId: string, order: { user_id: string | null }) {
  return clean(userId) === clean(order.user_id);
}

// 토스가 승인을 거절했을 때의 problem. 토스 상태를 그대로 올리고 토스 오류 코드는 tossCode 로 싣는다.
function tossConfirmFailed(status: number, data: TossPaymentData) {
  return new ProblemError(
    status,
    data.message ?? "결제 승인 실패",
    CODE.TOSS_CONFIRM_FAILED,
    data.code ? { tossCode: data.code } : undefined,
  );
}

// 잠근 뒤 검사(fn_claim_order_payment)가 거절했을 때의 problem. 잠그기 전 검사와 같은 코드와 문구다.
// 주문이 없는 경우도 already_processed 로 온다(주문은 지워지지 않아 읽은 뒤에 사라질 수 없다).
function orderNotApproved(orderStatus: string, approvalStatus: string) {
  return new ProblemError(
    409,
    // 학생 결제창이 열린 동안 학부모가 반려했으면 학생에게 반려를 알린다(토스 승인 전).
    approvalStatus === "rejected"
      ? "학부모가 결제 요청을 반려해 결제하지 못했습니다."
      : "학부모 승인이 완료되지 않은 주문입니다.",
    CODE.ORDER_NOT_APPROVED,
    { orderStatus, approvalStatus },
  );
}

function claimRefused(claim: ClaimRefusal | null) {
  const orderStatus = claim?.order_status ?? "";
  switch (claim?.reason) {
    case "not_approved":
      return orderNotApproved(orderStatus, claim.approval_status ?? "");
    case "refunded":
      return new ProblemError(
        409,
        "이미 환불된 주문입니다.",
        CODE.ORDER_REFUNDED,
        { orderStatus },
      );
    case "already_processed":
      return new ProblemError(
        409,
        "이미 처리된 결제입니다.",
        CODE.ORDER_ALREADY_PROCESSED,
        { orderStatus },
      );
    case "payer_mismatch":
      return new ProblemError(
        403,
        "결제자가 아닌 사람은 이 주문을 결제할 수 없습니다.",
        CODE.PAYER_MISMATCH,
      );
    case "parent_link_removed":
      return new ProblemError(
        409,
        "학부모 연결이 해제되어 결제할 수 없습니다.",
        CODE.PARENT_LINK_REMOVED,
      );
    default:
      return new ProblemError(500, MESSAGE, CODE.PAYMENT_CHECK_FAILED);
  }
}

// 지우기가 실패해도 원래 오류를 가리면 안 된다. 남은 표시는 fn_order_payment_hold_interval 이 지나면 스스로 무시된다.
async function releaseOrderPayment(
  supabaseAdmin: SupabaseClient,
  orderId: string,
  startedAt: string,
) {
  const { error } = await supabaseAdmin.rpc("fn_release_order_payment", {
    p_order_id: orderId,
    p_started_at: startedAt,
  });
  if (error) console.error("결제 시작 표시 지우기 실패:", orderId, error);
}

// 토스 승인은 났는데 확정 전에 학부모가 반려하거나 대체해 주문이 닫힌 늦은 승인이면 웹훅과 같은 규칙으로 돌려주고 409 를 만든다
// (전액 자동 취소, 실패나 가상계좌 입금은 시스템 환불 신청, apps/api/_lib/payment/lateApproval.ts). 토스 오류 문구와 코드는 고객에게 싣지 않는다.
// 주문이 닫히지 않았거나 돌려준 결과가 불확실하면(토스 조회 실패, 영구 DB 오류) null 이다. 호출부가 기존 500 으로 수동 대조를 부른다.
async function refundIfClosedMeanwhile(
  supabaseAdmin: SupabaseClient,
  {
    orderId,
    payment,
    secretKey,
  }: { orderId: string; payment: LateApprovalPayment; secretKey: string },
): Promise<ProblemError | null> {
  const { data: current, error } = await supabaseAdmin
    .from("orders")
    .select("approval_status, raw")
    .eq("id", orderId)
    .maybeSingle();
  if (error || !current || !APPROVAL_CLOSED.has(current.approval_status)) {
    return null;
  }
  // 가상계좌 승인은 계좌 발급일 뿐 입금 전이다. 환불 신청을 열지 않고 미입금 가상계좌를 토스에서 취소한다(웹훅의 입금 대기 경로와 같다).
  // 취소 실패는 주문 기록과 로그만 남긴다(돈이 들어온 적이 없다). 신규 카피, 위닝 확인 필요.
  if (payment.status === "WAITING_FOR_DEPOSIT") {
    const canceled = await cancelUnpaidVirtualAccount(supabaseAdmin, {
      orderId,
      paymentKey: String(payment.paymentKey ?? ""),
      raw:
        current.raw && typeof current.raw === "object"
          ? (current.raw as Record<string, unknown>)
          : {},
      secretKey,
    });
    return new ProblemError(
      409,
      "학부모가 결제 요청을 반려하거나 다른 상품으로 바꿔 발급된 가상계좌를 취소했습니다. 입금하지 마세요.",
      CODE.ORDER_NOT_APPROVED,
      {
        orderStatus: "canceled",
        approvalStatus: current.approval_status,
        virtualAccountCanceled: canceled,
      },
    );
  }
  const outcome = await refundLateApproval(supabaseAdmin, {
    orderId,
    approvalStatus: current.approval_status,
    payment,
    secretKey,
  });
  if (
    outcome.kind !== "auto_canceled" &&
    outcome.kind !== "auto_cancel_failed" &&
    outcome.kind !== "late_deposit_refund" &&
    outcome.kind !== "refund_already_handled"
  ) {
    return null;
  }
  const autoCanceled = outcome.kind === "auto_canceled";
  // 신규 카피, 위닝 확인 필요.
  return new ProblemError(
    409,
    autoCanceled
      ? "학부모가 결제 요청을 반려하거나 다른 상품으로 바꿔 이 결제를 취소했습니다. 결제 금액은 결제하신 수단으로 돌아갑니다."
      : "학부모가 결제 요청을 반려하거나 다른 상품으로 바꿔 이 결제는 환불로 돌려드립니다.",
    CODE.ORDER_NOT_APPROVED,
    {
      orderStatus: "canceled",
      approvalStatus: current.approval_status,
      autoCanceled,
    },
  );
}

const MESSAGE = "결제 승인 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.";

const guard = user({
  unhandledMessage: MESSAGE,
  logLabel: "confirm-payment",
});

// 돈이 움직이는 POST 라 멱등 키를 건다(소유자 결정 S3, B4). 같은 키 재요청은 첫 응답을 돌려줘 토스 승인을 다시 부르지 않는다.
// 아래 주문 재조회, 승인 상태 게이트, 토스 "이미 처리된 결제" 복구, 가드 붙은 최종 UPDATE 는 그대로 둘째 줄 방어선이다.
export const confirmPayment = userFactory
  .createApp()
  .post(
    "/",
    guard,
    // 결제 때 시간대 저장: X-Time-Zone 이 없으면 결제를 막는다(docs/현황/2026-12-03-전수조사.md "받지 못하면 결제를 막는다"). 멱등 키를 쓰기 전에 걸러 400 이 키에 묶이지 않게 한다.
    async (c, next) => {
      if (!c.var.timeZone) throw new TimeZoneRequiredError();
      await next();
    },
    idempotency(),
    validate("json", confirmPaymentBody),
    async (c) => {
      {
        const { supabaseAdmin, user: me } = c.var;
        const userId = me.id;
        const { paymentKey, orderId, amount } = c.req.valid("json");

        if (!paymentKey || !orderId || !amount) {
          throw new ProblemError(
            400,
            "필수 파라미터 누락(paymentKey/orderId/amount)",
            CODE.MISSING_PARAMS,
          );
        }

        const secretKey = getEnv("TOSS_SECRET_KEY");
        if (!secretKey) {
          throw new ProblemError(
            500,
            "서버에 TOSS_SECRET_KEY 가 설정되지 않았습니다.",
            CODE.TOSS_SECRET_MISSING,
          );
        }

        // 서버가 생성한 주문의 금액을 신뢰값으로 사용한다. (클라이언트가 보낸 amount 는 검증용)
        let order: OrderRecord | null = null;
        const { data: orderQueryData } = await supabaseAdmin
          .from("orders")
          // user_id / paid_at 은 권한 부여용이다(부여 대상 사용자 + 이용 시작 시각).
          // approval_status/payment_key 는 승인 호출 전 게이트용이다(아래).
          .select(
            "id, user_id, parent_profile_id, student_profile_id, approval_method, amount, status, approval_status, payment_key, paid_at, raw",
          )
          .eq("id", orderId)
          .maybeSingle();
        order = orderQueryData ?? null;

        if (order) {
          // QA 계정의 주문(결제 대상 학생이나 결제하는 학부모가 QA)은 승인하지 않는다.
          // 토스 승인은 실제 돈을 움직이고, 승인된 주문은 실제 환불 업무가 된다.
          for (const profileId of [order.user_id, order.parent_profile_id]) {
            if (profileId && (await isQaAccount(supabaseAdmin, profileId))) {
              throw qaBlocked(QA_ACCOUNT_RESTRICTED_CODE);
            }
          }

          // 학부모 수락 전에는 결제가 진행될 수 없다(sql/68
          // orders_approval_before_payment_check). paid/waiting_deposit 인 주문은
          // DB 불변식상 이미 approved 여야 하므로 이 게이트에 걸리지 않는다, 실제로
          // 걸리는 대상은 미승인 상태에서 승인 호출을 시도하는 pending 주문이다.
          if (order.approval_status !== APPROVAL_APPROVED) {
            throw orderNotApproved(order.status, order.approval_status);
          }

          if (order.status === STATUS_REFUNDED) {
            // 이미 환불 종결된 주문의 재승인 호출, 부활 금지.
            throw new ProblemError(
              409,
              "이미 환불된 주문입니다.",
              CODE.ORDER_REFUNDED,
              {
                orderStatus: order.status,
              },
            );
          }

          if (
            order.status === STATUS_PAID ||
            order.status === STATUS_WAITING_DEPOSIT
          ) {
            if (order.status === STATUS_PAID) {
              // paid 인데 저장된 payment_key 와 요청 paymentKey 가 다르면 같은 주문에
              // 대한 별개의 결제 시도다, 멱등 응답 대상이 아니라 막아야 한다.
              const storedKey = clean(order.payment_key);
              if (!storedKey || storedKey !== clean(paymentKey)) {
                throw new ProblemError(
                  409,
                  "이미 처리된 결제입니다.",
                  CODE.ORDER_ALREADY_PROCESSED,
                  { orderStatus: order.status },
                );
              }
            }
            // 이미 승인된 주문 (성공 페이지 재요청/새로고침 등) 저장해둔 승인 원본으로 멱등 응답.
            // waiting_deposit 도 여기서 걸러야 한다. 안 그러면 미입금 상태에서 새로고침할 때마다
            // 토스 승인 API를 재호출한다.
            const raw = order.raw || {};
            // 이미 paid 인 주문은 여기서 부여를 한 번 더 시도한다. 첫 승인 때
            // 부여가 실패했더라도(결제는 성공 처리되므로) 성공 페이지 재방문으로
            // 복구된다. waiting_deposit 은 아직 돈이 안 들어왔으므로 부여 금지,         // 입금 확인 시 apps/api/_routes/payment/toss-webhook.ts 가 부여한다.
            //
            // 단 이 재시도는 (a) 주문 소유자 본인만, (b) 회수, 제재된 권한은 되살리지
            // 않는 모드로만 돈다(restoreRevoked 를 넘기지 않는다 = false). 새 돈이
            // 들어온 근거가 없는 호출이므로 "복구"까지만 허용하고 "복원"은 막는다.
            // any: accessNotAttempted()의 자리표시 모양과 grantAndLog가 돌려주는
            // grantProgramAccessForOrder 원본 payload 모양이 다르다(위 489행과 같은
            // 이유).
            let access: any;
            if (order.status !== STATUS_PAID) {
              access = accessNotAttempted("waiting_deposit");
            } else if (!clean(order.user_id)) {
              // 비회원 결제(orders.user_id = null). 부여 대상이 없다, 소유자 확인
              // 이전에 걸러서 프런트가 '영구 실패' 로 안내할 수 있게 한다.
              access = accessNotAttempted("order_has_no_user");
            } else if (!isOrderOwner(userId, order)) {
              access = accessNotAttempted("not_order_owner");
            } else {
              access = await grantAndLog(supabaseAdmin, {
                orderId,
                userId: order.user_id!,
                paidAt: order.paid_at,
              });
            }

            return c.json({
              ...raw,
              // raw 에 토스 status(DONE | WAITING_FOR_DEPOSIT)가 들어 있다. raw 가 없는
              // 과거 주문을 위해 주문 상태에서 역산한 값을 폴백으로 둔다.
              status:
                raw.status ??
                (order.status === STATUS_PAID ? "DONE" : "WAITING_FOR_DEPOSIT"),
              orderId,
              totalAmount: order.amount,
              alreadyConfirmed: true,
              access,
            });
          }
          if (order.status === STATUS_CANCELED) {
            // 취소, 만료로 종결된 주문. 성공 URL 재방문(히스토리, 북마크)으로 여기까지 올 수
            // 있는데, 승인 API를 다시 부르면 실패가 돌아오는 것 말고는 얻을 게 없다.
            throw new ProblemError(
              409,
              "이미 처리된 결제입니다.",
              CODE.ORDER_ALREADY_PROCESSED,
              { orderStatus: order.status },
            );
          }
          // 결제자와 승인 방식 맞추기. 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (마):
          // "\"동의만 함\" 주문은 학생만 결제한다. 학부모가 직접 내려면 반려한 뒤 학생이 다시 요청하게 한다. 서버는 결제 승인 때 결제자를 승인 방식과 맞춰 본다."
          // 동의만 함 주문과 본인 주문(self, 학부모 연결 없음)은 student_profile_id 인 사람만, 그 밖의 주문(학부모 결제)은 학생이 아닌 사람만 결제한다.
          // 본인 주문의 student_profile_id 는 학생 본인이거나, 학부모가 본인 몫으로 산 주문(학부모 직접 결제)이면 그 학부모다.
          const consentOnly =
            order.approval_method === APPROVAL_METHOD_CONSENT_ONLY;
          const studentPays =
            consentOnly || order.approval_method === APPROVAL_METHOD_SELF;
          const payerIsStudent = userId === order.student_profile_id;
          if (studentPays !== payerIsStudent) {
            throw new ProblemError(
              403,
              consentOnly
                ? "학부모 동의가 끝난 주문은 학생만 결제할 수 있습니다."
                : studentPays
                  ? "학생 본인 주문은 학생만 결제할 수 있어요."
                  : "학생이 결제할 수 없는 주문입니다.",
              CODE.PAYER_MISMATCH,
            );
          }

          // 모든 주문은 결제자(orders.user_id)와 승인하는 사람이 같아야 한다. orders_user_id_is_payer_check 가
          // user_id 를 결제자(학부모 결제는 학부모, 동의만 함은 학생)로 맞춰 두므로 위 역할 검사에 걸리지 않는 다른 사람도 여기서 막는다.
          if (!isOrderOwner(userId, order)) {
            throw new ProblemError(
              403,
              "결제자가 아닌 사람은 이 주문을 결제할 수 없습니다.",
              CODE.PAYER_MISMATCH,
            );
          }

          // 결제 승인 때 학부모 연결이 해제됐으면 결제를 막는다(같은 (마) 문단 "결제 승인 때 학부모 연결이 해제됐으면 결제를 막는다").
          // 동의만 함 주문(학생 결제)과 학부모 결제 주문 모두 쌍 주문이라 연결을 다시 본다. 본인 주문은 쌍이 아니라 건너뛴다.
          if (!studentPays || consentOnly) {
            const { data: linked, error: linkError } = await supabaseAdmin.rpc(
              "fn_is_linked_pair",
              {
                p_a: order.student_profile_id,
                p_b: order.parent_profile_id,
              },
            );
            if (linkError) throw linkError;
            if (linked !== true) {
              throw new ProblemError(
                409,
                "학부모 연결이 해제되어 결제할 수 없습니다.",
                CODE.PARENT_LINK_REMOVED,
              );
            }
          }

          // 학부모 직접 결제: 본인 주문의 학생 자리에 학부모가 있으면(결제자가 학부모 회원) 나이 확인 대상이 아니다.
          let payerIsParent = false;
          if (order.approval_method === APPROVAL_METHOD_SELF) {
            const { data: payerProfile, error: payerError } =
              await supabaseAdmin
                .from("profiles")
                .select("member_type")
                .eq("id", userId)
                .maybeSingle();
            if (payerError) {
              console.error("결제자 회원 유형 조회 실패:", payerError);
              throw new ProblemError(500, MESSAGE, CODE.PAYMENT_CHECK_FAILED);
            }
            payerIsParent = payerProfile?.member_type === "parent";
          }

          if (studentPays && !payerIsParent) {
            // 학생이 본인 명의로 결제하려면 만 14세 이상이어야 한다(생일 당일부터, 학생 시간대의 오늘). 나이 계산은 DB 함수가 한다.
            // 결제자가 학부모 회원인 본인 몫 주문은 위에서 payerIsParent 로 걸러져 이 확인을 건너뛴다.
            // 동의 때 막았더라도 그 뒤 생년월일, 시간대가 바뀌었을 수 있어 결제 승인 때 한 번 더 본다. 토스 호출 전이다.
            const { data: canPayAlone, error: ageError } =
              await supabaseAdmin.rpc("fn_student_can_pay_alone", {
                p_student_id: order.student_profile_id,
              });
            if (ageError) throw ageError;
            if (canPayAlone !== true) {
              throw new ProblemError(
                403,
                "만 14세 미만이거나 생년월일이 없는 학생은 본인 명의로 결제할 수 없어요.",
                CODE.STUDENT_AGE_NOT_ELIGIBLE,
              );
            }
          }

          if (Number(order.amount) !== Number(amount)) {
            throw new ProblemError(
              400,
              "주문 금액이 일치하지 않습니다.",
              CODE.AMOUNT_MISMATCH,
            );
          }

          // P0-2: 승인 직전 쿠폰 재검증(sql/55_coupon_policy.sql fn_revalidate_order_coupons).
          // 30분 소프트 홀드가 풀린 뒤 결제해도 여기 없이는 아무도 막지 않아, 같은 쿠폰이
          // 서로 다른 두 paid 주문에 붙을 수 있었다(팀 보고 시나리오 참고). 이미 paid/
          // waiting_deposit/canceled 인 주문은 위에서 먼저 return 하므로 여기 도달하는
          // 주문은 pending(또는 이전 시도의 failed, failed 는 종결이 아니라 재시도
          // 가능, 위 STATUS_FAILED 주석 참고) 뿐이다. 멱등 재응답 경로(이미 paid 인
          // 주문)에는 이 재검증을 걸지 않는다, 재검증이 제외하는 건 "이 주문 자신의"
          // redemption 뿐이라 자기참조 오류는 없지만, 이미 승인된 결제를 재확인 요청
          // 한 번으로 되돌릴 방법이 없어(카드 승인, 즉시 입장 모두 기정사실) 걸어봐야
          // 사용자를 막을 수만 있고 구제할 수는 없기 때문이다.
          const { data: revalidateRows, error: revalidateError } =
            await supabaseAdmin.rpc("fn_revalidate_order_coupons", {
              p_order_id: orderId,
            });

          if (revalidateError) {
            // 돈이 걸린 판단: RPC 자체가 실패하면(네트워크, 권한 오류) 쿠폰 이상 유무를 알
            // 수 없다. 낙관적으로 통과시키면 이 재검증이 막으려던 이중 사용을 그대로
            // 열어주고, 그 손실(쿠폰 부정 사용, 카드 승인, 즉시 입장 확정)은 되돌릴 수
            // 없다. 반대로 막아서 생기는 비용은 되돌릴 수 있다, STATUS_FAILED 는 종결이
            // 아니라 재시도 가능하도록 이미 설계돼 있어(위 STATUS_FAILED 주석), 사용자는
            // 같은 결제창에서 다시 승인을 시도할 수 있다. 그래서 fail-closed 를 택한다.
            console.error(
              "fn_revalidate_order_coupons 호출 실패:",
              revalidateError,
            );
            await supabaseAdmin
              .from("orders")
              .update({ status: STATUS_FAILED })
              .eq("id", orderId)
              .eq("status", STATUS_PENDING);
            // :249 의 "쿠폰이 실제로 무효" 문구와 다르다, 여기는 재검증 RPC 호출
            // 자체가 실패한 경우(서버 장애)라 쿠폰 상태를 알 수 없다. 사용자가 할 수
            // 있는 건 재시도뿐이라 Login.jsx:116 과 같은 골격("~중 문제가
            // 발생했습니다. 다시 시도해 주세요.")을 쓴다. "취소되었습니다" 는 쓰지
            // 않는다, 토스 승인 호출 전에 막는 경로라 결제가 일어난 적이 없다.
            throw new ProblemError(
              500,
              "결제 승인 확인 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.",
              CODE.PAYMENT_CHECK_FAILED,
            );
          }

          const invalidCoupon = (revalidateRows || []).find(
            (row: CouponCheck) => row.ok === false,
          );
          if (invalidCoupon) {
            // 이미 다른 paid 주문에 같은 쿠폰이 귀속돼 있는 등, 이 주문에 붙은 쿠폰이
            // 더 이상 유효하지 않다. 토스 승인 API를 아예 호출하지 않는다, 승인 후
            // 취소로는 이미 발생한 이득(카드 포인트 적립, 즉시 입장)을 완전히 되돌릴 수
            // 없어 사전 차단이 유일한 방어선이다.
            await supabaseAdmin
              .from("orders")
              .update({ status: STATUS_FAILED })
              .eq("id", orderId)
              .eq("status", STATUS_PENDING);
            // 문구는 팀 리드가 승인한 코퍼스 규범 문자열이다(2026-08-11). "취소되었습니다"
            // 라고 쓰지 않는다, 이 경로는 토스 승인 API를 호출하기 전에 막는 것이라
            // 결제가 일어난 적이 없다. couponId/reason 은 구조화 필드로 실어 클라이언트가
            // 사유를 판단하게 한다.
            throw new ProblemError(
              409,
              "적용한 쿠폰을 사용할 수 없어 결제를 진행하지 못했습니다. 쿠폰을 다시 선택해 주세요.",
              CODE.COUPON_INVALID,
              {
                couponId: invalidCoupon.coupon_id,
                reason: invalidCoupon.reason,
              },
            );
          }
        }

        // 결제한 사람의 profiles.time_zone 을 브라우저 시간대로 덮어쓴다(내정보 값보다 앞선다).
        // 부여의 하루 경계가 이 값을 읽는다. 주문, 결제자, 승인, 연결 검사를 모두 통과한 뒤 돈이 움직이기 전에 쓰고, 실패하면 토스를 부르지 않는다.
        if (order) {
          const { error: timeZoneError } = await supabaseAdmin
            .from("profiles")
            .update({ time_zone: c.var.timeZone })
            .eq("id", userId);
          if (timeZoneError) {
            console.error("결제 시간대 저장 실패:", timeZoneError);
            throw new ProblemError(500, MESSAGE, CODE.PAYMENT_CHECK_FAILED);
          }
        }

        let claimedAt = "";
        // 토스를 부르기 전에 주문을 잡는다. 학생이 결제를 시작하면 학부모는 더는 반려할 수 없다(fn_respond_enrollment 가 결제 시작 표시를 본다).
        if (order) {
          const { data: claim, error: claimError } = await supabaseAdmin.rpc(
            "fn_claim_order_payment",
            {
              p_order_id: orderId,
              p_payer: userId,
            },
          );
          if (claimError) throw claimError;
          if (claim?.ok !== true) throw claimRefused(claim);
          claimedAt = claim.started_at;
        }

        // 토스 승인 API 호출. 주문이 있으면 DB 금액을, 없으면 요청 금액을 사용한다.
        const confirmAmount = order ? Number(order.amount) : Number(amount);
        const auth = Buffer.from(`${secretKey}:`).toString("base64");
        // 결제 시작 표시는 토스가 승인하지 않았다고 확정한 응답일 때만 지운다(4xx 승인 거절, 재조회로 취소, 만료 확정).
        // 결과가 불확실하면(시간 초과, 네트워크 예외, 던져진 모든 오류, 토스 5xx, 재조회 실패) 지우지 않는다.
        // 이유: 그 사이 토스가 승인했을 수 있어서, 지워서 반려를 열면 돈이 나간 주문을 학부모가 반려할 수 있다.
        // 남긴 표시는 fn_order_payment_hold_interval(5분)이 지나면 스스로 무시되고, 그 안에 학생이 다시 시도하면 ALREADY_PROCESSED 복구가 주문을 확정한다.
        // 승인이 성공하면 지우지 않는다. 주문이 paid 로 넘어가면 반려는 WC040 으로 이미 막히고, 표시는 결제를 시작한 시각의 기록으로 남는다.
        let definiteFailure = false;
        let data: TossPaymentData;
        try {
          const tossRes = await tossFetch(TOSS_CONFIRM_URL, {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              paymentKey,
              orderId,
              amount: confirmAmount,
            }),
          });

          data = (await tossRes.json()) as TossPaymentData;

          if (!tossRes.ok) {
            if (isAlreadyProcessedTossError(data?.code)) {
              // 우리 쪽 승인 요청이 실패로 보여도, 토스가 "이미 처리된 결제"라고
              // 답했다면 이전 시도(네트워크 유실로 응답만 못 받은 재시도 등)가 실제로는
              // 성공했다는 뜻이다. 실패로 확정하지 않고 토스 조회 API로 정본 상태를 다시
              // 얻어 아래 성공 경로에 그대로 합류시킨다(멱등 재시도 복구).
              const queryRes = await tossFetch(
                `${TOSS_ORDER_QUERY_URL}/${encodeURIComponent(orderId)}`,
                {
                  headers: { Authorization: `Basic ${auth}` },
                },
              );
              const queried = (await queryRes.json()) as TossPaymentData;

              // 재조회 status 게이트: ALREADY_PROCESSED 가 곧 "성공"을 뜻하지 않는다,         // 이전 시도가 승인까지는 갔지만 이후 취소/만료됐을 수 있다(1차 승인 성공         // DB 확정 UPDATE 실패로 pending 잔존 토스 콘솔 취소/VA 만료 사용자가
              // 성공 URL 재시도 confirm 이 ALREADY_PROCESSED 재조회 status=CANCELED).
              // 여기서 무조건 성공 경로에 합류시키면 취소, 환불된 결제가 paid 주문 +
              // 프로그램 권한(회수분 복원 포함)으로 부활한다. DONE/WAITING_FOR_DEPOSIT
              // 만 성공 경로 진입을 허용하고, 나머지(CANCELED/PARTIAL_CANCELED/EXPIRED/
              // ABORTED 등)는 orders 를 건드리지 않고 종결 상태 정리는 웹훅(mapStatus
              // 경로)에 맡긴다.
              const RECOVERABLE_TOSS_STATUSES = new Set([
                "DONE",
                "WAITING_FOR_DEPOSIT",
              ]);

              if (
                queryRes.ok &&
                RECOVERABLE_TOSS_STATUSES.has(queried?.status ?? "")
              ) {
                data = queried;
              } else if (queryRes.ok) {
                definiteFailure = TERMINAL_TOSS_STATUSES.has(
                  queried?.status ?? "",
                );
                console.error(
                  "이미 처리된 결제 재조회 성공했으나 상태가 회수 불가:",
                  orderId,
                  queried?.status,
                );
                throw new ProblemError(
                  409,
                  "이미 처리된 결제입니다.",
                  CODE.ORDER_ALREADY_PROCESSED,
                  { tossStatus: queried?.status },
                );
              } else {
                console.error(
                  "이미 처리된 결제 재조회 실패:",
                  orderId,
                  queried,
                );
                if (order) {
                  await supabaseAdmin
                    .from("orders")
                    .update({ status: STATUS_FAILED })
                    .eq("id", orderId)
                    .eq("status", STATUS_PENDING);
                }
                throw tossConfirmFailed(tossRes.status, data);
              }
            } else {
              // 토스가 실패를 반환한 경우 (금액 위변조, 토스 승인 자체가 거절된 경우 등)
              // 주문 실패 기록. 단 아직 승인 전인 주문(pending)만 덮어쓴다. 웹훅이
              // 먼저 canceled/paid 로 올려놓은 주문을 이 경로가 failed 로 지우면 취소
              // 이력과 승인실패가 구분되지 않고, paid_at 이 남은 채 status 만 failed 인
              // 모순 레코드가 생긴다.
              if (order) {
                await supabaseAdmin
                  .from("orders")
                  .update({ status: STATUS_FAILED })
                  .eq("id", orderId)
                  .eq("status", STATUS_PENDING);
              }
              definiteFailure = TOSS_NOT_APPROVED_CODES.has(
                String(data?.code ?? ""),
              );
              throw tossConfirmFailed(tossRes.status, data);
            }
          }
        } catch (error) {
          if (order && definiteFailure)
            await releaseOrderPayment(supabaseAdmin, orderId, claimedAt);
          throw error;
        }

        // 승인 성공 주문을 확정한다. 단 가상계좌는 아직 입금 전이므로 paid 로 올리지
        // 않고, 입금 시각을 뜻하는 paid_at 도 비워 둔다.
        const waitingForDeposit = data.status === "WAITING_FOR_DEPOSIT";
        // 즉시 입장의 '이용 시작일'은 이 값에서 파생된다(orders 스키마는 그대로 두고
        // paid_at 하나만 원천으로 쓴다, 시작일/기간 컬럼을 새로 만들지 않는다).
        const paidAt = waitingForDeposit ? null : new Date().toISOString();

        // any: accessNotAttempted()의 자리표시 모양(camelCase serviceKeys)과 RPC가
        // 실제로 돌려주는 fn_grant_program_access_for_order payload(snake_case
        // service_keys/ledger_inserted 포함)가 서로 다른 모양이다(기존 동작, 주석
        // 그대로 유지, 아래 access 대입부 주석 참고). 두 모양을 하나로 정확히
        // 타이핑하려면 RPC 반환 형태를 새로 정의해야 해서 이 파일 범위를 넘는다.
        let access: any = accessNotAttempted("order_not_found");

        if (order) {
          // orders 확정 UPDATE + 권한 부여를 한 트랜잭션으로 묶는다(sql/79
          // fn_finalize_paid_order), 예전에는 이 둘이 별도 왕복이라 그 사이 크래시
          // 하면 "paid 인데 권한만 없는" 주문이 남았다.
          //
          // status 필터(p_require_pending_or_failed=true): pending(정상 최초 승인)
          // 또는 failed(토스 일시 장애 후 재시도, 위 STATUS_FAILED 주석대로 failed 는
          // 종결이 아니다)일 때만 확정한다. 그 외(동시 웹훅 등 레이스로 이미
          // paid/canceled/refunded 로 바뀐 경우)는 RPC 내부 UPDATE 가 0 행으로 끝나
          // ok:false 를 돌려준다.
          //
          // amount 조건(p_confirm_amount): :251 에서 이 시점 이전에 order.amount 를
          // 확인했더라도, 그 확인과 이 호출 사이(토스 승인 왕복 포함)에 다른 학부모의
          // fn_respond_enrollment 가 이 주문의 30분 경과 redemption 을 void+원복
          // (discount_amount/amount 상향, sql/71) 시키면, 토스는 이미 지난
          // confirmAmount 로 승인됐는데 status 만 보고 통과해 "amount 는 원복됐지만
          // 실제 청구는 옛 금액" 인 paid 주문이 남는다(과소청구 기록 + 쿠폰 이중 사용
          // 가능). confirmAmount 와 현재 orders.amount 가 다르면 RPC 내부 UPDATE 를
          // 0 행으로 실패시켜 아래 500(승인 성공, 기록 실패, payment_key 로그 + 수동
          // 대조) 경로로 자연 합류시킨다. 신규 문구 없음.
          const { data: finalizeResult, error: finalizeError } =
            await supabaseAdmin.rpc("fn_finalize_paid_order", {
              p_order_id: orderId,
              p_status: waitingForDeposit
                ? STATUS_WAITING_DEPOSIT
                : STATUS_PAID,
              p_payment_key: paymentKey,
              p_method: data.method ?? null,
              p_paid_at: paidAt,
              p_raw: data,
              p_confirm_amount: confirmAmount,
              p_require_pending_or_failed: true,
              // 방금 토스 승인이 성공한 "새 결제"다. 이전에 환불로 회수된 권한이
              // 있어도 되살려야 한다(재구매) true. 운영자 제재
              // (access_status='suspended')는 이 경로에서도 유지된다(RPC 내부 위임).
              p_restore_revoked: true,
              // 테스트 키 승인은 같은 트랜잭션에서 is_test_payment 로 표시한다.
              // 라이브 키는 인자를 생략해 기존 호출과 같다(SQL 기본값 false).
              ...(isTossTestKey(secretKey) ? { p_is_test_payment: true } : {}),
            });

          if (finalizeError || !finalizeResult?.ok) {
            // 토스 승인은 이미 성공했다, 여기서 200 을 돌려주면 돈은 들어왔는데 우리
            // 기록, 권한 부여는 빠진 채로 사용자가 성공으로 오인한다. 권한 부여는
            // 스킵하고 paymentKey 를 로그에 남겨 운영자가 토스 콘솔과 수동 대조할 수
            // 있게 한 뒤 500 으로 재시도를 유도한다.
            console.error("orders 확정 실패(승인은 성공):", {
              orderId,
              paymentKey,
              finalizeError,
              finalizeResult,
            });
            const lateApproval = await refundIfClosedMeanwhile(supabaseAdmin, {
              orderId,
              payment: { ...data, paymentKey } as LateApprovalPayment,
              secretKey,
            });
            if (lateApproval) throw lateApproval;
            throw new ProblemError(
              500,
              "결제 승인 처리 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.",
              CODE.PAYMENT_RECORD_FAILED,
            );
          }

          // 가상계좌(waiting_deposit)에는 권한을 주지 않는다, 계좌만 발급됐고 돈은
          // 안 들어왔다. 입금 확인 시 apps/api/_routes/payment/toss-webhook.ts 가 같은 RPC 로 부여한다.
          // access 는 fn_grant_program_access_for_order 원본 payload(ok/granted/
          // service_keys/skipped/error/ledger_inserted, 전부 snake_case) 그대로다
          //, apps/web/src/pages/PaymentSuccess.jsx 는 ok/error/granted 세 필드만 읽는다.
          access = finalizeResult.access;
          if (waitingForDeposit) {
            console.log(
              "program_access grant skipped (waiting_deposit):",
              orderId,
            );
          } else if (!access.ok) {
            console.error(
              "program_access grant failed:",
              orderId,
              access.error,
            );
          } else {
            console.log(
              "program_access granted:",
              orderId,
              access.granted,
              `ledger_inserted=${access.ledger_inserted ?? 0}`,
            );
          }
        }

        return c.json({ ...data, access } satisfies z.output<
          typeof confirmPaymentResponse
        >);
      }
    },
  )
  .all("/", methodNotAllowed("POST"));
