// POST /api/checkout/respond-enrollment  { orderId, approve, couponIds?, rejectReason? }
// Authorization: Bearer <access_token>   Idempotency-Key: <uuid>
//
// 학부모가 학생의 결제 요청을 수락(쿠폰 확정)하거나 반려한다. 계약은 shared/checkout/respond-enrollment.ts 다.
// fn_respond_enrollment 는 auth.uid() = 주문의 학부모인지 직접 검사하는 SECURITY DEFINER 함수라 service_role 이 아니라 호출자 토큰의 클라이언트로 부른다.
// 수락은 coupon_redemptions 를 확정하고 주문 금액을 바꾸므로(쿠폰 상태 변경) Idempotency-Key 가 필수다(소유자 결정 S3, B4). 같은 키의 재전송은 첫 2xx 응답을 그대로 받는다.
// RPC 자신의 상태 검사(WC023, WC040: 이미 처리된 주문은 다시 응답 못 함)는 24시간이 지난 재시도를 막는 둘째 줄로 남는다.
//
//   200 { items }   400 VALIDATION_FAILED, IDEMPOTENCY_KEY_REQUIRED, REJECT_REASON_REQUIRED   401 UNAUTHENTICATED
//   403 NOT_ORDER_PARENT   404 ORDER_NOT_FOUND   405 METHOD_NOT_ALLOWED   409 ORDER_NOT_PENDING, PAYMENT_IN_PROGRESS, IDEMPOTENCY_KEY_IN_FLIGHT
//   422 IDEMPOTENCY_KEY_MISMATCH   500

import type { z } from "zod";
import {
  respondEnrollmentBody,
  type respondEnrollmentResponse,
} from "../../../shared/checkout/respond-enrollment.js";
import {
  RESPOND_PROBLEMS,
  rpcProblem,
} from "../../_lib/checkout/rpcProblem.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { idempotency } from "../../_lib/hono/idempotency.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { cancelVirtualAccountAfterClose } from "../../_lib/payment/virtualAccountCancel.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";
import { TimeZoneRequiredError } from "../../_lib/timeZone.js";

const guard = user({
  unhandledMessage: "결제 요청에 응답하지 못했습니다.",
  logLabel: "checkout/respond-enrollment",
  headers: { "Cache-Control": "no-store" },
});

export const respondEnrollment = userFactory
  .createApp()
  .post(
    "/",
    guard,
    idempotency(),
    validate("json", respondEnrollmentBody),
    async (c) => {
      const { orderId, approve, couponIds, rejectReason } = c.req.valid("json");
      // 수락한 주문은 곧바로 토스 결제창으로 가고 결제 확정(confirm-payment)이 시간대를 요구한다. 쿠폰을 확정하기 전에 막는다. 반려는 결제로 이어지지 않아 거르지 않는다.
      if (approve && !c.var.timeZone) throw new TimeZoneRequiredError();

      const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
        "fn_respond_enrollment",
        {
          p_order_id: orderId,
          p_approve: approve,
          ...(rejectReason === undefined
            ? {}
            : { p_reject_reason: rejectReason }),
          ...(couponIds === undefined ? {} : { p_coupon_ids: couponIds }),
        },
      );
      if (error) rpcProblem(error, RESPOND_PROBLEMS);
      // 반려로 닫힌 주문에 미입금 가상계좌가 남아 있으면 토스에서 취소한다(사용자 결정 2026-12-07). 실패는 기록과 로그만 하고 반려를 막지 않는다.
      if (!approve) {
        await cancelVirtualAccountAfterClose(c.var.supabaseAdmin, orderId);
      }

      return c.json({ items: data } satisfies z.output<
        typeof respondEnrollmentResponse
      >);
    },
  )
  .all("/", methodNotAllowed("POST"));
