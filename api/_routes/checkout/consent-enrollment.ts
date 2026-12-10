// POST /api/checkout/consent-enrollment  { orderId }
// Authorization: Bearer <access_token>
//
// 학부모가 학생의 결제 요청에 결제 없이 동의만 한다. 계약은 shared/checkout/consent-enrollment.ts 다.
// 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가): "주문에 승인 방식(\"동의만 함\" 또는 \"학부모 결제\")을 따로 기록하고 ... 누가 언제 동의했는지 주문에 남는다."
// fn_consent_enrollment 는 auth.uid() = 주문의 학부모인지 직접 검사하는 SECURITY DEFINER 함수라 service_role 이 아니라 호출자 토큰의 클라이언트로 부른다.
// 멱등 키는 받지 않는다: 돈, 쿠폰, 이용 횟수를 바꾸지 않고(쿠폰은 동의 때 붙이지 않는다) 같은 호출을 한 번 더 하면 RPC 가 WC023 으로 막는다.
//
//   200 { items }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   403 NOT_ORDER_PARENT, STUDENT_AGE_NOT_ELIGIBLE   404 ORDER_NOT_FOUND
//   405 METHOD_NOT_ALLOWED   409 ORDER_NOT_PENDING, PARENT_LINK_REMOVED, CONSENT_CLOSED   500
// 2026-12-10 decisions (2)-6 "동의만 함을 닫는다": 새 동의는 모두 CONSENT_CLOSED 다. 이미 동의한 주문의 결제와 이력은 그대로다.
// STUDENT_AGE_NOT_ELIGIBLE: 학생이 만 14세 미만이거나 생년월일이 없다(fn_student_can_pay_alone). 학부모는 반려하고 직접 결제한다.

import type { z } from "zod";
import {
  consentEnrollmentBody,
  type consentEnrollmentResponse,
} from "../../../shared/checkout/consent-enrollment.js";
import {
  CONSENT_PROBLEMS,
  rpcProblem,
} from "../../_lib/checkout/rpcProblem.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "결제 동의를 처리하지 못했습니다.",
  logLabel: "checkout/consent-enrollment",
  headers: { "Cache-Control": "no-store" },
});

export const consentEnrollment = userFactory
  .createApp()
  .post("/", guard, validate("json", consentEnrollmentBody), async (c) => {
    const { orderId } = c.req.valid("json");

    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_consent_enrollment",
      { p_order_id: orderId },
    );
    if (error) rpcProblem(error, CONSENT_PROBLEMS);

    return c.json({ items: data } satisfies z.output<
      typeof consentEnrollmentResponse
    >);
  })
  .all("/", methodNotAllowed("POST"));
