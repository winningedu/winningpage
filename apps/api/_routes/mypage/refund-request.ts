// POST /api/mypage/refund-request  { order_id, reason, order_item_ids?, refund_bank?, refund_account?, refund_holder? }
// Authorization: Bearer <access_token>
//
// 환불 신청. 계약은 packages/shared/mypage/refund.ts 다. fn_request_refund 는 auth.uid() 로 신청자(주문의 학생 또는 학부모)를 정하는 SECURITY DEFINER 함수라
// service_role 이 아니라 호출자 토큰의 클라이언트로 불러 함수 자신의 판정(소유 WC005, 결제 상태 WC006, 중복 WC007, 이미 환불 WC037, 반려 WC057,
// 환불계좌 WC058, 대상 항목 WC060, 항목 겹침 WC061, 학부모 명의 계좌 표시 불가 WC131)이 그대로 적용되게 한다. 금액은 받지 않는다. 함수가 fn_refund_quote 로 다시 산정해 기록한다.
// 거부 사유는 SQLSTATE 를 problem code 로 싣는다(apps/api/_lib/mypage/refundError.ts).
//
// Idempotency-Key 는 받지 않는다. 이 함수는 돈, 회차, 쿠폰을 바꾸지 않고 신청 행 하나를 만들며(환불 실행은 어드민의 fn_complete_refund),
// 같은 주문의 열린 신청이 있으면 advisory lock 아래에서 WC007 로 막아 재전송이 두 번째 신청을 만들지 못한다.
//
//   200 { id, order_id, status, approval_status }
//   400 VALIDATION_FAILED, WC058   401 UNAUTHENTICATED   403 WC005   409 WC006, WC007, WC037, WC057, WC060, WC061, WC131   500

import {
  requestRefundBody,
  type requestRefundResponse,
} from "@winning/shared/mypage/refund.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { refundError } from "#api/_lib/mypage/refundError.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "환불 신청에 실패했습니다.",
  logLabel: "mypage/refund-request",
  headers: { "Cache-Control": "no-store" },
});

export const refundRequest = userFactory
  .createApp()
  .post("/", guard, validate("json", requestRefundBody), async (c) => {
    const body = c.req.valid("json");
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_request_refund",
      {
        p_order_id: body.order_id,
        p_reason: body.reason,
        ...(body.order_item_ids
          ? { p_order_item_ids: body.order_item_ids }
          : {}),
        ...(body.refund_bank !== undefined
          ? { p_refund_bank: body.refund_bank }
          : {}),
        ...(body.refund_account !== undefined
          ? { p_refund_account: body.refund_account }
          : {}),
        ...(body.refund_holder !== undefined
          ? { p_refund_holder: body.refund_holder }
          : {}),
        ...(body.account_parent_named !== undefined
          ? { p_account_parent_named: body.account_parent_named }
          : {}),
      },
    );
    if (error) throw refundError(error);
    return c.json({
      id: data.id,
      order_id: data.order_id,
      status: data.status,
      approval_status: data.approval_status,
    } satisfies z.output<typeof requestRefundResponse>);
  })
  .all("/", methodNotAllowed("POST"));
