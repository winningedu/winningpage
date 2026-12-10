// POST /api/checkout/parent-create-enrollment  { originalOrderId, productIds }
// Authorization: Bearer <access_token>   Idempotency-Key: <uuid>
//
// 학부모가 학생이 신청한 것과 다른 상품으로 새 결제 요청을 만든다(원 주문은 자동 대체). 계약은 shared/checkout/parent-create-enrollment.ts 다.
// fn_parent_create_enrollment 는 auth.uid() = 원 주문의 학부모인지 직접 검사하는 SECURITY DEFINER 함수라 호출자 토큰의 클라이언트로 부른다.
// orders, order_items 를 새로 만들고 원 주문을 대체하는 돈이 걸린 쓰기라 Idempotency-Key 가 필수다(소유자 결정 S3, B4).
// RPC 자신의 원 주문 상태 검사(WC053)는 키가 풀린 뒤의 재시도를 막는 둘째 줄로 남는다.
//
//   200 { items }   400 VALIDATION_FAILED, IDEMPOTENCY_KEY_REQUIRED   401 UNAUTHENTICATED   403 NOT_ORDER_PARENT   404 ORDER_NOT_FOUND
//   405 METHOD_NOT_ALLOWED   409 ORDER_NOT_PENDING, PAYMENT_IN_PROGRESS, IDEMPOTENCY_KEY_IN_FLIGHT   422 IDEMPOTENCY_KEY_MISMATCH   500

import type { z } from "zod";
import {
  parentCreateEnrollmentBody,
  type parentCreateEnrollmentResponse,
} from "../../../shared/checkout/parent-create-enrollment.js";
import { CREATE_PROBLEMS, rpcProblem } from "../../_lib/checkout/rpcProblem.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { idempotency } from "../../_lib/hono/idempotency.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { cancelVirtualAccountAfterClose } from "../../_lib/payment/virtualAccountCancel.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";
import { TimeZoneRequiredError } from "../../_lib/timeZone.js";

const guard = user({
  unhandledMessage: "상품 변경 결제 요청을 만들지 못했습니다.",
  logLabel: "checkout/parent-create-enrollment",
  headers: { "Cache-Control": "no-store" },
});

export const parentCreateEnrollment = userFactory
  .createApp()
  .post(
    "/",
    guard,
    // 새 주문은 곧바로 토스 결제창으로 가고 결제 확정(confirm-payment)이 시간대를 요구한다. 멱등 키를 쓰기 전에 걸러 400 이 키에 묶이지 않게 한다.
    async (c, next) => {
      if (!c.var.timeZone) throw new TimeZoneRequiredError();
      await next();
    },
    idempotency(),
    validate("json", parentCreateEnrollmentBody),
    async (c) => {
      const { originalOrderId, productIds } = c.req.valid("json");

      const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
        "fn_parent_create_enrollment",
        {
          p_original_order_id: originalOrderId,
          p_items: productIds.map((id) => ({ product_id: id })),
        },
      );
      if (error) rpcProblem(error, CREATE_PROBLEMS);
      // 대체로 닫힌 원 주문에 미입금 가상계좌가 남아 있으면 토스에서 취소한다(사용자 결정 2026-12-07). 실패는 기록과 로그만 한다.
      await cancelVirtualAccountAfterClose(
        c.var.supabaseAdmin,
        originalOrderId,
      );

      return c.json({ items: data } satisfies z.output<
        typeof parentCreateEnrollmentResponse
      >);
    },
  )
  .all("/", methodNotAllowed("POST"));
