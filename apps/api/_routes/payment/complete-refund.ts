// Vercel 서버리스 함수: 환불 완료 처리(어드민 전용)
//
// 왜 필요한가
//   기존에는 어드민이 fn_complete_refund RPC를 직접 불렀다(apps/web/src/pages/Admin.tsx).
//   그 함수는 refund_requests.status='completed' 로 찍고 이용 권한을
//   회수할 뿐, **돈을 실제로 돌려주는 토스 API 호출이 어디에도 없었다**, //   카드는 부분취소를 걸지 않고, 가상계좌, 계좌이체는 계좌 정보 자체가 없어
//   환급할 방법이 없었다(qa-payment 환불 흐름 점검 보고, 2026-08-22).
//   이 라우트가 그 갭을 메운다: **토스 결제취소가 성공해야만** DB를
//   완료로 바꾼다, 돈이 안 돌아갔는데 완료로 찍히는 사고를 구조적으로 막는다.
//
// 흐름
//   1) 어드민 판정과 환불 요청 메뉴 edit 권한(admin() 의 permission).
//   2) refund_requests + orders 를 service role 로 읽는다(어드민은 남의
//      주문도 봐야 하므로 RLS 우회가 필요하다).
//   3) 상태 선검사, approval_status='approved', status in
//      (approved, processing) 가 아니면 토스를 부르기 전에 막는다(돈이
//      움직인 뒤 fn_complete_refund 가 거부하는 사고를 사전에 차단).
//   4) 토스 결제 조회(GET /v1/payments/{paymentKey})로 **이 환불 건 금액과
//      같은 취소가 이미 있는지** 확인한다, 있으면(재클릭, 네트워크 재시도)
//      새 취소 호출 없이 그 결과를 그대로 쓴다(멱등).
//   5) 없으면 POST 취소(Idempotency-Key = refund_requests.id 고정값, 토스
//      공식 15일 유효). 가상계좌 결제는 refundReceiveAccount(은행 코드, //      계좌번호, 예금주)를 함께 보낸다, refund_requests.refund_bank 등
//      3필드가 정본이다(RefundRequestModal/RefundApprovalModal이 채운다).
//   6) 취소 응답 원본을 refund_requests.toss_cancel 에 저장한다(증빙,
//      fn_complete_refund 는 이 컬럼을 보지 않는다).
//   7) fn_complete_refund RPC 호출, **어드민 본인의 세션 토큰으로** 부른다
//      (service role 아님). fn_complete_refund 내부의 is_admin() 은
//      auth.uid() 를 읽는데, service role 요청에는 auth.uid() 가 없어(항상
//      NULL) 이 함수가 무조건 42501 로 거부한다. 토스 취소는 이미 service
//      role 로 끝냈으니, 상태 전이 RPC만 어드민 본인 토큰으로 재호출해
//      DB 함수의 is_admin() 게이트를 그대로 살린다(기존 Admin.tsx가 브라우저
//      세션으로 부르던 것과 동일한 인증 경로).
//
// 실패 시 DB를 건드리지 않는다(토스 4xx/5xx를 그대로 반환), 단, 이미 취소가
// 끝난 뒤 fn_complete_refund 만 실패하면(예: WC039 재견적 가드) 돈은 이미
// 돌아갔지만 DB는 아직 완료가 아니다. 이 경우 어드민이 같은 버튼을 다시
// 누르면 4)단계가 기취소를 찾아 토스 재호출 없이 7)단계만 재시도된다, // 그래서 별도 보정 절차 없이 재클릭이 곧 복구 경로다.
//
// 필요 환경변수: TOSS_SECRET_KEY(apps/api/_routes/payment/confirm-payment.ts와 동일), Supabase
// URL/secret 키(SUPABASE_SECRET_KEY, apps/api/_lib/supabaseAdmin.js), publishable 키
// (VITE_SUPABASE_PUBLISHABLE_KEY, 7)단계에서 어드민 토큰을 실어 보내는
// 클라이언트 생성용).

import type { Database, Json } from "@winning/core/db/database.types.js";
import {
  COMPLETE_REFUND_CODE,
  completeRefundBody,
  type completeRefundResponse,
} from "@winning/shared/payment/complete-refund.js";
import { ACCOUNT_NUMBER_MAX_LENGTH } from "@winning/shared/refund/contract.js";
import type { z } from "zod";
import { admin, createAdminApp, userClient } from "#api/_lib/hono/admin.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { requestRefundAccount } from "#api/_lib/payment/payerNotice.js";
import {
  ALREADY_HANDLED,
  REFUND_AMOUNT_ERROR_MESSAGE,
  refundAmountProblem,
} from "#api/_lib/refund/amountProblem.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";
import { tossFetch } from "#api/_lib/tossFetch.js";

export interface TossCancelEntry {
  cancelAmount?: number;
  cancelReason?: string;
  [key: string]: unknown;
}

export interface TossPaymentLookup {
  status?: string;
  balanceAmount?: number;
  cancels?: TossCancelEntry[] | null;
  code?: string;
  message?: string;
  [key: string]: unknown;
}

interface RefundReceiveAccount {
  bank: string;
  accountNumber: string;
  holderName: string;
}

export interface TaggedCancelInput {
  cancelReason: string;
  cancelAmount: number;
  isVirtualAccount: boolean;
  refundBank?: string | null;
  refundAccount?: string | null;
  refundHolder?: string | null;
}

export interface CancelRequestInput extends TaggedCancelInput {
  refundRequestId: string | number;
}

export interface TossCancelInput {
  cancelReason: string;
  cancelAmount: number;
  refundReceiveAccount?: RefundReceiveAccount;
}

export const TOSS_PAYMENT_QUERY_URL =
  "https://api.tosspayments.com/v1/payments";
const TOSS_CANCEL_PATH_SUFFIX = "cancel";
const TOSS_INVALID_REFUND_ACCOUNT = "INVALID_REFUND_ACCOUNT_INFO";
// 토스 에러 코드 표(read 2026-12-07): "403 EXCEED_MAX_REFUND_DUE 환불 가능한 기간이 지났습니다.", "403 NOT_CANCELABLE_PAYMENT 취소 할 수 없는 결제 입니다."
// NOT_CANCELABLE_PAYMENT 는 이미 취소된 결제에도 오므로(토스 FAQ) 조회가 CANCELED 가 아닐 때만 취소 불가로 본다.
const TOSS_CANCEL_UNAVAILABLE = new Set([
  "EXCEED_MAX_REFUND_DUE",
  "NOT_CANCELABLE_PAYMENT",
]);
const TOSS_CANCELED_STATUS = new Set(["CANCELED", "PARTIAL_CANCELED"]);

// 토스가 준 에러 코드는 우리 코드와 섞이지 않게 별도 멤버로 싣는다.
function tossExtra(code: unknown): Record<string, unknown> | undefined {
  return typeof code === "string" && code ? { tossCode: code } : undefined;
}

function clean(value: unknown): string {
  return String(value || "").trim();
}

// 토스 결제취소 API의 refundReceiveAccount.accountNumber 제약(공식 문서:
// 숫자만, 최대 20자). RefundAccountFields.tsx가 프런트 입력 단계에서 이미
// 정규화하지만, 여기서도 방어적으로 한 번 더 거른다, DB에 하이픈 섞인
// 레거시 값이 남아 있거나 프런트를 거치지 않고 RPC를 직접 호출한 경우까지
// 대비하는 이중 안전망이다.

export function normalizeAccountNumber(value: unknown): string {
  return String(value || "")
    .replace(/[^0-9]/g, "")
    .slice(0, ACCOUNT_NUMBER_MAX_LENGTH);
}

/**
 * orders.raw 에 virtualAccount 키가 실제로 있는지 본다(toss 응답 원본).
 * 값이 아예 없거나(키 부재) jsonb null 이면 카드/간편결제/계좌이체로 본다.
 */
export function isVirtualAccountPayment(
  raw: Record<string, unknown> | null | undefined,
): boolean {
  if (!raw) return false;
  const value = raw.virtualAccount;
  return value !== null && value !== undefined;
}

/**
 * cancelReason 에 실어 보내는 refund_request 식별 태그. buildCancelRequestBody
 * 와 findMatchingCancel 이 같은 포맷을 공유해야 매칭이 성립한다.
 */
function refundRequestTag(refundRequestId: string | number): string {
  return `[rr:${refundRequestId}]`;
}

/**
 * cancels 에서 cancelReason 에 꼬리표가 붙은 취소를 찾는다. 수동처리 환불(`[mr:<창 키>]`)이 쓰고, 금액은 보지 않는다.
 */
export function findTaggedCancel(
  cancels: TossCancelEntry[] | null | undefined,
  tag: string,
): TossCancelEntry | null {
  if (!Array.isArray(cancels)) return null;
  return (
    cancels.find(
      (entry) =>
        typeof entry?.cancelReason === "string" &&
        entry.cancelReason.includes(tag),
    ) ?? null
  );
}

/**
 * 토스 결제 조회(GET) 응답의 cancels 배열에서 이 환불 건의 취소를 찾는다.
 *
 * 1순위: cancelReason 에 이 환불 건 태그(`[rr:<id>]`)가 붙은 항목, 있으면
 * 금액과 무관하게 그것이 정본이다(같은 주문, 같은 금액의 부분환불이 여러 건
 * 있어도 태그로 정확히 구분된다. 과거에는 금액만 봐서 남의 취소를 자기
 * 것으로 오판할 수 있었다, 이제는 태그가 그 오판을 막는다).
 * 2순위(하위 호환): 태그가 아예 없는 레거시 취소(태그 도입 이전에 걸린
 * 것) 중 금액이 일치하는 항목. 단, **다른** refund_request 의 태그가 붙은
 * 항목은 이 폴백에서 제외한다, 태그가 있는데 내 것이 아니면 명백히 남의
 * 취소이기 때문이다.
 */
export function findMatchingCancel(
  cancels: TossCancelEntry[] | null | undefined,
  amount: number,
  refundRequestId: string | number,
): TossCancelEntry | null {
  if (!Array.isArray(cancels)) return null;

  const myTag = refundRequestTag(refundRequestId);
  const tagged = cancels.find(
    (entry) =>
      typeof entry?.cancelReason === "string" &&
      entry.cancelReason.includes(myTag),
  );
  if (tagged) return tagged;

  const untaggedOrMine = cancels.filter((entry) => {
    const reason =
      typeof entry?.cancelReason === "string" ? entry.cancelReason : "";
    return !reason.includes("[rr:") && !reason.includes("[mr:");
  });

  return (
    untaggedOrMine.find(
      (entry) => Number(entry?.cancelAmount) === Number(amount),
    ) ?? null
  );
}

// 토스 cancelReason 필드 길이 제약(공식 문서: 최대 200자).
const CANCEL_REASON_MAX_LENGTH = 200;

/**
 * 토스 결제취소 API 요청 바디를 구성한다. cancelReason 앞에 이 환불 건의
 * refund_request 식별 태그(`[rr:<id>]`)를 붙인다, findMatchingCancel 이
 * 이 태그로 "같은 주문, 같은 금액의 다른 부분환불"과 정확히 구분한다.
 * 태그가 항상 맨 앞이라 200자 제한으로 자르더라도 태그는 보존된다.
 * 가상계좌 결제가 아니면 refundReceiveAccount 를 아예 넣지 않는다(카드,  * 계좌이체, 간편결제는 이 필드를 받지 않는다). 가상계좌인데 은행/계좌번호/
 * 예금주 중 하나라도 비어 있으면 refundReceiveAccount 를 채우지 않는다,  * 호출부가 그 경우 토스를 부르기 전에 422 로 막아야 한다(값을 지어내지
 * 않는다).
 */
export function buildCancelRequestBody(
  params: CancelRequestInput,
): TossCancelInput {
  return buildTaggedCancelBody(
    refundRequestTag(params.refundRequestId),
    params,
  );
}

/** buildCancelRequestBody 의 본체. 꼬리표를 호출부가 정한다(수동처리 환불은 `[mr:<창 키>]`). */
export function buildTaggedCancelBody(
  tag: string,
  params: TaggedCancelInput,
): TossCancelInput {
  const taggedReason = `${tag} ${params.cancelReason}`.slice(
    0,
    CANCEL_REASON_MAX_LENGTH,
  );
  const body: TossCancelInput = {
    cancelReason: taggedReason,
    cancelAmount: params.cancelAmount,
  };

  if (!params.isVirtualAccount) return body;

  const bank = clean(params.refundBank);
  const accountNumber = normalizeAccountNumber(params.refundAccount);
  const holderName = clean(params.refundHolder);
  if (!bank || !accountNumber || !holderName) return body;

  body.refundReceiveAccount = { bank, accountNumber, holderName };
  return body;
}

/**
 * 재클릭, 네트워크 재시도가 같은 취소를 중복 실행하지 않도록 refund_request
 * id 하나로 고정한 Idempotency-Key. 토스 공식 문서 기준 키는 15일간
 * 유효하다, 그 안의 재시도는 첫 요청과 동일하게 처리된다.
 * 그래서 토스가 환불계좌를 거절한 뒤에는 거절 횟수를 붙여 다시 받은 계좌가 새 요청이 되게 한다.
 */
export function buildIdempotencyKey(
  refundRequestId: string | number,
  accountRejections = 0,
  adjustedAmount: number | null = null,
): string {
  const key = [
    `refund-request-${refundRequestId}`,
    ...(accountRejections > 0 ? [accountRejections] : []),
    ...(adjustedAmount === null ? [] : [`a${adjustedAmount}`]),
  ];
  return key.join("-");
}

// fn_complete_refund 가 영문 사유로 던지는 코드의 안내문. 서버가 토스를 부르기 전에 막는 경우의 경쟁 상태에서만 닿는다.
const OWN_ERROR_MESSAGE: Record<string, string> = {
  WC036: ALREADY_HANDLED,
  WC156:
    "학부모 명의 계좌로 받는 환불 신청입니다. 현금 환급으로 처리해 주세요.",
};

const guard = admin({
  // 토스 취소가 실제 돈을 움직이므로 환불 요청 메뉴의 edit 가 필요하다.
  permission: { key: "refundRequests", level: "edit" },
  unhandledMessage: "환불 완료 처리 중 오류가 발생했습니다.",
  logLabel: "complete-refund",
});

const problem = (
  status: number,
  message: string,
  code: string,
  extra?: Record<string, unknown>,
) => new ProblemError(status, message, code, extra);

// 이 파일이 하나의 POST 라우트다. 루트 앱(apps/api/_routes/app.ts)이 payment 앱을 .route("/api", payment) 로 붙인다.
// 멱등 키(소유자 결정 S3)는 둘째 줄이다. 첫째 줄은 환불 건 고정 토스 Idempotency-Key 와 기취소 조회다.
export const completeRefund = createAdminApp()
  .post(
    "/",
    guard,
    idempotency(),
    validate("json", completeRefundBody),
    async (c) => {
      const { refundRequestId, account, amount, adjustReason } =
        c.req.valid("json");
      const supabaseAdmin = c.var.supabaseAdmin;
      const respond = (body: z.output<typeof completeRefundResponse>) =>
        c.json(body);

      const { data: refundRequest, error: refundError } = await supabaseAdmin
        .from("refund_requests")
        .select(
          "id, order_id, amount, quoted_amount, reason, status, approval_status, refund_bank, refund_account, refund_holder, account_parent_named, created_by_system, refund_account_rejections",
        )
        .eq("id", refundRequestId)
        .maybeSingle();

      if (refundError || !refundRequest) {
        throw problem(
          404,
          "환불 신청을 찾을 수 없습니다.",
          COMPLETE_REFUND_CODE.REFUND_NOT_FOUND,
        );
      }

      // 이미 완료된 건의 재호출은 순수 성공 응답으로 흡수한다. 토스도 다시 부르지 않고 fn_complete_refund 도 다시 시도하지 않는다.
      if (refundRequest.status === "completed") {
        return respond({ alreadyCompleted: true });
      }

      // fn_complete_refund 가 곧 다시 볼 조건이지만 토스를 부르기 전에 미리 걸러야 한다.
      // 안 그러면 승인 안 된 신청인데 돈만 취소되고 DB 는 완료로 못 바뀌는 사고가 난다.
      if (refundRequest.approval_status !== "approved") {
        throw problem(
          409,
          "아직 승인되지 않은 환불 신청입니다.",
          COMPLETE_REFUND_CODE.NOT_APPROVED,
        );
      }
      // 관리자 승인(approved)이나 이전 처리중(processing) 건만 카드 환불한다. 접수, 검토중은 승인 전이고 현금처리중은
      // 현금 환급으로 정한 건이다(REV-02#3, REV-01-2#7). fn_complete_refund 도 같은 상태를 다시 본다.
      if (!["approved", "processing"].includes(refundRequest.status)) {
        throw problem(
          409,
          ALREADY_HANDLED,
          COMPLETE_REFUND_CODE.STATUS_NOT_REFUNDABLE,
        );
      }

      // 학부모 명의 계좌로 받는 신청은 토스가 예금주와 구매자명을 대조해 거절하므로 토스를 부르지 않는다. 어드민이 현금 환급(fn_start_cash_refund)으로 처리한다.
      // 자동 취소 실패 시스템 신청도 같다(REV-02#1).
      if (refundRequest.account_parent_named) {
        throw problem(
          409,
          "학부모 명의 계좌로 받는 환불 신청입니다. 현금 환급으로 처리해 주세요.",
          COMPLETE_REFUND_CODE.REFUND_PARENT_ACCOUNT,
        );
      }

      // 관리자가 직접 받은 계좌는 토스를 부르기 전에 신청에 저장한다. 계좌를 넣을 수 있는 신청인지는 함수가 판정한다.
      let target = refundRequest;
      if (account) {
        const { data: saved, error: saveError } = await userClient(c).rpc(
          "fn_set_system_refund_account",
          {
            p_refund_request_id: refundRequestId as number,
            p_refund_bank: account.bank,
            p_refund_account: account.account,
            p_refund_holder: account.holder,
          },
        );
        if (saveError) {
          throw saveError.code === COMPLETE_REFUND_CODE.ACCOUNT_NOT_SETTABLE
            ? problem(
                409,
                "이 신청에는 환불계좌를 넣을 수 없습니다. 창을 다시 열어 주세요.",
                COMPLETE_REFUND_CODE.ACCOUNT_NOT_SETTABLE,
              )
            : problem(
                500,
                "환불계좌를 저장하지 못했습니다.",
                COMPLETE_REFUND_CODE.REFUND_COMPLETE_FAILED,
              );
        }
        target = { ...refundRequest, ...saved };
      }

      const { data: order, error: orderError } = await supabaseAdmin
        .from("orders")
        .select("id, payment_key, amount, raw")
        .eq("id", refundRequest.order_id)
        .maybeSingle();

      if (orderError || !order) {
        throw problem(
          404,
          "주문을 찾을 수 없습니다.",
          COMPLETE_REFUND_CODE.ORDER_NOT_FOUND,
        );
      }

      // 시스템 신청(늦은 승인)은 늘 결제 전액을 돌려준다(캐논 결정 2026-12-07). 다른 금액이면 돈이 움직이기 전에 막는다. fn_complete_refund 도 WC135 로 다시 본다.
      if (
        refundRequest.created_by_system &&
        Number(refundRequest.amount) !== Number(order.amount)
      ) {
        throw problem(
          409,
          "늦은 결제를 돌려주는 시스템 환불은 결제 금액 전액으로만 처리할 수 있습니다.",
          COMPLETE_REFUND_CODE.SYSTEM_REFUND_AMOUNT_FIXED,
        );
      }

      const paymentKey = clean(order.payment_key);
      if (!paymentKey) {
        throw problem(
          409,
          "결제 승인 키가 없어 토스 결제취소를 진행할 수 없습니다.",
          COMPLETE_REFUND_CODE.PAYMENT_KEY_MISSING,
        );
      }

      const secretKey = getEnv("TOSS_SECRET_KEY");
      if (!secretKey) {
        throw problem(
          500,
          "서버에 TOSS_SECRET_KEY 가 설정되지 않았습니다.",
          COMPLETE_REFUND_CODE.TOSS_SECRET_MISSING,
        );
      }
      const auth = Buffer.from(`${secretKey}:`).toString("base64");

      const raw = (order.raw || {}) as Record<string, unknown>;
      const isVirtualAccount = isVirtualAccountPayment(raw);
      const cancelAmount = amount ?? Number(refundRequest.amount);
      // 처음 신청 금액이 기준액이다. 기준액과 다른 금액은 멱등 키도 달라야 토스가 앞선 거절 응답을 되돌려주지 않는다.
      const quotedAmount = Number(
        refundRequest.quoted_amount ?? refundRequest.amount,
      );

      // 기취소 확인: 이 환불 건 금액의 취소가 이미 있으면 토스 호출을 생략한다.
      const queryRes = await tossFetch(
        `${TOSS_PAYMENT_QUERY_URL}/${encodeURIComponent(paymentKey)}`,
        { headers: { Authorization: `Basic ${auth}` } },
      );
      const queried = (await queryRes.json()) as TossPaymentLookup;

      if (!queryRes.ok) {
        throw problem(
          502,
          queried?.message || "토스 결제 조회에 실패했습니다.",
          COMPLETE_REFUND_CODE.TOSS_QUERY_FAILED,
          tossExtra(queried?.code),
        );
      }

      // 토스가 거절한 답을 신청에 남긴다. 저장에 실패해도 관리자에게 가는 거절 안내는 그대로 낸다.
      const recordOnRequest = async (
        values: Database["public"]["Tables"]["refund_requests"]["Update"],
      ) => {
        const { error: refusedError } = await supabaseAdmin
          .from("refund_requests")
          .update(values)
          .eq("id", refundRequestId);
        if (refusedError) {
          console.error(
            "환불 거절 기록 저장 실패:",
            refundRequestId,
            refusedError,
          );
        }
      };
      // 토스가 이 환불을 돌려줄 수 없다고 답한 시각. 시스템 환불은 이 값이 있어야 현금 환급한다(WC132).
      const recordRefusal = () =>
        recordOnRequest({ card_cancel_refused_at: new Date().toISOString() });

      const rejections = Number(refundRequest.refund_account_rejections ?? 0);
      let cancelResult: TossCancelEntry | Record<string, unknown> | null =
        findMatchingCancel(queried.cancels, cancelAmount, refundRequest.id);

      // 이 신청의 취소가 다른 금액으로 이미 나갔으면 그 금액 그대로 끝내야 장부가 돈과 맞는다.
      if (
        amount !== undefined &&
        cancelResult &&
        Number(cancelResult.cancelAmount) !== cancelAmount
      ) {
        throw problem(
          409,
          REFUND_AMOUNT_ERROR_MESSAGE.WC166 as string,
          COMPLETE_REFUND_CODE.AMOUNT_ALREADY_SENT,
        );
      }

      // 보낼 계좌가 없으면 토스를 부르지 않는다. 보낸 금액을 남기기 전에 막는다.
      if (
        !cancelResult &&
        isVirtualAccount &&
        !(
          clean(target.refund_bank) &&
          clean(target.refund_account) &&
          clean(target.refund_holder)
        )
      ) {
        throw problem(
          422,
          "가상계좌 환불에는 환불계좌(은행/계좌번호/예금주) 정보가 필요합니다.",
          COMPLETE_REFUND_CODE.REFUND_ACCOUNT_REQUIRED,
        );
      }

      // 토스로 보내기 전에 금액을 신청에 남긴다. 함수가 최대 환불 금액, 조정 사유, 이미 보낸 금액과의 일치를 판정한다.
      if (amount !== undefined) {
        const { error: amountError } = await userClient(c).rpc(
          "fn_set_refund_amount",
          {
            p_refund_request_id: refundRequestId as number,
            p_amount: amount,
            ...(adjustReason && { p_reason: adjustReason }),
            p_card: true,
            ...(!cancelResult &&
              typeof queried.balanceAmount === "number" && {
                p_provider_cap: queried.balanceAmount,
              }),
          },
        );
        if (amountError) throw refundAmountProblem(amountError);
      }

      if (!cancelResult) {
        // 결과를 모르는 취소가 남아 있는 동안은 현금 환급이 열리지 않는다(fn_start_cash_refund WC167).
        // 금액을 보낸 요청은 위 fn_set_refund_amount 가 남겼고, 금액 없는 요청은 여기서 상태를 조건으로 남긴다.
        if (amount === undefined) {
          const { data: marked, error: markError } = await supabaseAdmin
            .from("refund_requests")
            .update({ card_sent_amount: cancelAmount })
            .eq("id", refundRequestId)
            .in("status", ["approved", "processing"])
            .select("id")
            .maybeSingle();
          if (markError) {
            throw problem(
              500,
              "환불 완료 처리에 실패했습니다. 잠시 뒤 다시 눌러 주세요.",
              COMPLETE_REFUND_CODE.REFUND_COMPLETE_FAILED,
            );
          }
          if (!marked) {
            throw problem(
              409,
              ALREADY_HANDLED,
              COMPLETE_REFUND_CODE.STATUS_NOT_REFUNDABLE,
            );
          }
        }

        const cancelBody = buildCancelRequestBody({
          cancelReason: refundRequest.reason || "고객 요청",
          cancelAmount,
          isVirtualAccount,
          refundRequestId: refundRequest.id,
          refundBank: target.refund_bank,
          refundAccount: target.refund_account,
          refundHolder: target.refund_holder,
        });

        const cancelRes = await tossFetch(
          `${TOSS_PAYMENT_QUERY_URL}/${encodeURIComponent(paymentKey)}/${TOSS_CANCEL_PATH_SUFFIX}`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/json",
              "Idempotency-Key": buildIdempotencyKey(
                refundRequest.id,
                rejections,
                cancelAmount === quotedAmount ? null : cancelAmount,
              ),
            },
            body: JSON.stringify(cancelBody),
          },
        );
        const cancelData = (await cancelRes.json()) as TossPaymentLookup;

        if (!cancelRes.ok) {
          // 돈이 안 움직였다. DB 를 건드리지 않고 토스 에러를 그대로 올린다.
          console.error("토스 결제취소 실패:", refundRequestId, cancelData);
          // 확정 거절(409 처리 중, 429 요청 제한을 뺀 4xx)은 돈이 안 움직였으므로 보낸 금액을 비워 금액을 다시 고치거나 현금 환급할 수 있게 한다.
          const clearSentAmount = async () => {
            if (
              cancelRes.status < 500 &&
              ![409, 429].includes(cancelRes.status)
            ) {
              await recordOnRequest({ card_sent_amount: null });
            }
          };
          // 토스가 환불계좌의 번호나 예금주가 결제 구매자명과 다르다고 한 경우다. 우리가 이름을 따로 대조하지 않고 토스 판정을 그대로 알린다.
          if (cancelData?.code === TOSS_INVALID_REFUND_ACCOUNT) {
            // 고객 신청과 시스템 신청 모두 거절을 남겨 결제한 사람이 계좌를 다시 넣게 한다(REV-02-1#2.8).
            // 시스템 신청은 취소 불가 시각도 남겨 현금 환급(fn_start_cash_refund)으로 갈 수 있게 한다.
            const rejectedAt = new Date().toISOString();
            await clearSentAmount();
            await recordOnRequest({
              ...(refundRequest.created_by_system && {
                card_cancel_refused_at: rejectedAt,
              }),
              refund_account_rejected_at: rejectedAt,
              refund_account_rejections: rejections + 1,
            });
            // 결제한 사람에게 계좌를 다시 넣어 달라고 알린다(REV-02-1#2.8). 알림은 던지지 않고, 거절마다 한 번이다.
            await requestRefundAccount(supabaseAdmin, {
              orderId: refundRequest.order_id,
              amount: Number(refundRequest.amount),
              reason: "toss_rejected",
              dedupeKey: `refundAccountRequest:${refundRequestId}:rejected:${rejectedAt}`,
            });
            throw problem(
              422,
              "환불계좌의 예금주가 결제한 구매자명과 달라 토스가 환불을 거절했습니다. 학생 명의 계좌인지 확인하고, 학생 명의 계좌가 없으면 학부모 명의 계좌로 현금 환급 처리해 주세요.",
              COMPLETE_REFUND_CODE.REFUND_ACCOUNT_MISMATCH,
              tossExtra(cancelData.code),
            );
          }
          // 토스가 더는 이 결제를 취소할 수 없다고 했다. 거절 뒤 결제를 다시 조회해 판정한다(취소 전 조회 뒤 다른 경로가 취소했을 수 있다).
          // 다시 조회한 결제에 이 환불 건의 취소가 있으면 기취소 경로처럼 그 취소로 완료 처리한다.
          // 취소되지 않은 결제일 때만 그 시각을 남겨 시스템 환불도 현금 환급(fn_start_cash_refund)으로 갈 수 있게 한다.
          if (!TOSS_CANCEL_UNAVAILABLE.has(String(cancelData?.code))) {
            await clearSentAmount();
            throw problem(
              cancelRes.status,
              cancelData?.message || "토스 결제취소에 실패했습니다.",
              COMPLETE_REFUND_CODE.TOSS_CANCEL_FAILED,
              tossExtra(cancelData?.code),
            );
          }
          const freshRes = await tossFetch(
            `${TOSS_PAYMENT_QUERY_URL}/${encodeURIComponent(paymentKey)}`,
            { headers: { Authorization: `Basic ${auth}` } },
          );
          const fresh = (await freshRes.json()) as TossPaymentLookup;
          cancelResult = freshRes.ok
            ? findMatchingCancel(fresh.cancels, cancelAmount, refundRequest.id)
            : null;
          if (
            !cancelResult &&
            freshRes.ok &&
            !TOSS_CANCELED_STATUS.has(String(fresh.status))
          ) {
            await clearSentAmount();
            await recordRefusal();
            throw problem(
              409,
              "토스가 이 결제를 더는 취소할 수 없다고 답했습니다. 현금 환급으로 처리해 주세요.",
              COMPLETE_REFUND_CODE.CARD_CANCEL_UNAVAILABLE,
              tossExtra(cancelData?.code),
            );
          }
          if (!cancelResult) {
            throw problem(
              cancelRes.status,
              cancelData?.message || "토스 결제취소에 실패했습니다.",
              COMPLETE_REFUND_CODE.TOSS_CANCEL_FAILED,
              tossExtra(cancelData?.code),
            );
          }
        } else {
          cancelResult =
            findMatchingCancel(
              cancelData.cancels,
              cancelAmount,
              refundRequest.id,
            ) || cancelData;
        }
      }

      // 증빙 저장. 재클릭으로 기취소를 찾은 경우도 다시 저장해 둔다(첫 시도가 여기 도달하기 전에 끊겼을 수 있다).
      const { error: cancelSaveError } = await supabaseAdmin
        .from("refund_requests")
        // cancelResult 는 토스 취소 응답(TossCancelEntry, [key: string]: unknown) 또는 그 파생 Record 다.
        // 벤더 JSON 원본이라 실제 값은 항상 JSON-safe 지만 인덱스 시그니처가 unknown 이라 Json 과 구조적으로 안 맞는다.
        .update({ toss_cancel: cancelResult as Json })
        .eq("id", refundRequestId);
      if (cancelSaveError) {
        // 저장 실패는 완료 처리를 막지 않는다. 증빙은 부가 정보이고 정본은 토스 콘솔에 이미 남아 있다. 로그만 남긴다.
        console.error(
          "refund_requests.toss_cancel 저장 실패(계속 진행):",
          refundRequestId,
          cancelSaveError,
        );
      }

      // 상태 전이: 어드민 본인 토큰으로 호출해 fn_complete_refund 내부의 is_admin()(auth.uid() 기반)을 만족시킨다.
      const { data: completeResult, error: completeError } = await userClient(
        c,
      ).rpc("fn_complete_refund", {
        // PostgREST 는 문자열 id 도 받는다(이전 핸들러가 본문 값을 그대로 보냈다). 생성 타입은 number, string 이다.
        p_refund_request_id: refundRequestId as number,
        p_admin_memo: null as unknown as string,
      });

      if (completeError) {
        // 토스 취소는 이미 성공했다. 재클릭하면 기취소 확인 단계가 취소를 찾아 이 단계만 재시도된다.
        console.error(
          "토스 취소 성공, fn_complete_refund 실패:",
          refundRequestId,
          completeError,
        );
        // WC 코드는 함수가 직접 만든 한국어 안내문이라 그대로 싣는다. 그 밖의 DB 오류는 내부 정보가 섞일 수 있어 고정 문구만 보낸다.
        const isOwnError = /^WC\d+$/.test(completeError.code ?? "");
        // 함수가 영문 사유만 던지는 코드는 화면에 보일 한국어 문구를 따로 둔다.
        const ownMessage =
          OWN_ERROR_MESSAGE[completeError.code ?? ""] ?? completeError.message;
        throw problem(
          409,
          isOwnError
            ? ownMessage
            : "환불 완료 처리에 실패했습니다. 잠시 뒤 다시 눌러 주세요.",
          isOwnError
            ? (completeError.code as string)
            : COMPLETE_REFUND_CODE.REFUND_COMPLETE_FAILED,
        );
      }

      return respond({ refund: completeResult });
    },
  )
  .all("/", methodNotAllowed("POST"));
