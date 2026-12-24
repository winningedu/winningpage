// POST /api/mypage/refund-reapply  { refund_request_id }
// Authorization: Bearer <access_token>
//
// 결제한 사람이나 학부모가 반려한 자동 취소 실패 신청을 다시 신청한다(REV-02#1). 계약은 packages/shared/mypage/refund.ts 다.
// fn_reapply_system_refund 는 auth.uid() 를 판정하는 SECURITY DEFINER 함수라 호출자 토큰의 클라이언트로 부른다
// (없음 WC026, 권한 WC027, 대상 아님 WC168).
//
// Idempotency-Key 는 받지 않는다. 주문당 열린 시스템 신청은 하나라(자원 키) 다시 보내면 같은 신청 id 를 돌려준다.
//
//   200 { id }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   403 WC027   404 WC026   409 WC168   500

import {
  reapplyRefundBody,
  type reapplyRefundResponse,
} from "@winning/shared/mypage/refund.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { refundError } from "#api/_lib/mypage/refundError.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "환불을 다시 신청하지 못했어요.",
  logLabel: "mypage/refund-reapply",
  headers: { "Cache-Control": "no-store" },
});

export const refundReapply = userFactory
  .createApp()
  .post("/", guard, validate("json", reapplyRefundBody), async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_reapply_system_refund",
      { p_refund_request_id: c.req.valid("json").refund_request_id },
    );
    if (error) throw refundError(error);
    return c.json({ id: data } satisfies z.output<
      typeof reapplyRefundResponse
    >);
  })
  .all("/", methodNotAllowed("POST"));
