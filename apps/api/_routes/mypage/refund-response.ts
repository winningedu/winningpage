// POST /api/mypage/refund-response  { refund_request_id, approve, reject_reason?, refund_bank?, refund_account?, refund_holder? }
// Authorization: Bearer <access_token>
//
// 학부모가 자녀의 환불 신청에 승인 또는 반려로 응답한다. 계약은 packages/shared/mypage/refund.ts 다. fn_respond_refund 는 auth.uid() 가 그 신청의 학부모인지 판정하는
// SECURITY DEFINER 함수라 service_role 이 아니라 호출자 토큰의 클라이언트로 불러 함수 자신의 판정(없음 WC026, 권한 WC027, 이미 응답 WC028, 반려 사유 WC029,
// 환불계좌 WC058, 학부모 명의 계좌 표시 불가 WC131)이 그대로 적용되게 한다. 거부 사유는 SQLSTATE 를 problem code 로 싣는다(apps/api/_lib/mypage/refundError.ts).
//
// Idempotency-Key 는 받지 않는다. 이 함수는 돈, 회차, 쿠폰을 바꾸지 않고(환불 실행은 어드민의 fn_complete_refund) 신청 행을 FOR UPDATE 로 잠근 채
// 응답 상태를 한 번만 바꾼다. 이미 응답한 신청은 WC028 로 막혀 재전송이 두 번 적용되지 않는다.
//
//   200 { id, status, approval_status }
//   400 VALIDATION_FAILED, WC029, WC058   401 UNAUTHENTICATED   403 WC027   404 WC026   409 WC028, WC131   500

import {
  respondRefundBody,
  type respondRefundResponse,
} from "@winning/shared/mypage/refund.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { refundError } from "#api/_lib/mypage/refundError.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "환불 요청 응답에 실패했습니다.",
  logLabel: "mypage/refund-response",
  headers: { "Cache-Control": "no-store" },
});

export const refundResponse = userFactory
  .createApp()
  .post("/", guard, validate("json", respondRefundBody), async (c) => {
    const body = c.req.valid("json");
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_respond_refund",
      {
        p_refund_request_id: body.refund_request_id,
        p_approve: body.approve,
        ...(body.reject_reason !== undefined
          ? { p_reject_reason: body.reject_reason }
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
      status: data.status,
      approval_status: data.approval_status,
    } satisfies z.output<typeof respondRefundResponse>);
  })
  .all("/", methodNotAllowed("POST"));
