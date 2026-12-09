// POST /api/mypage/refund-account  { refund_request_id, refund_bank, refund_account, refund_holder, account_parent_named? }
// Authorization: Bearer <access_token>
//
// 학부모가 계좌 없는 시스템 환불 신청(닫힌 주문에 들어온 가상계좌 입금, fn_open_auto_cancel_refund)에 환불계좌를 넣는다(사용자 결정 2026-12-07).
// 계약은 shared/mypage/refund.ts 다. fn_set_system_refund_account 는 auth.uid() 가 그 신청의 학부모인지 판정하는 SECURITY DEFINER 함수라
// 호출자 토큰의 클라이언트로 부른다(없음 WC026, 권한 WC027, 대상 아님 WC134, 세 칸 WC058, 학부모 명의 표시 불가 WC131).
//
// Idempotency-Key 는 받지 않는다. 돈을 움직이지 않고(환불 실행은 관리자의 환불처리) 같은 값으로 다시 보내면 같은 결과다.
//
//   200 { id, status }   400 VALIDATION_FAILED, WC058   401 UNAUTHENTICATED   403 WC027   404 WC026   409 WC134, WC131   500

import type { z } from "zod";
import {
  setRefundAccountBody,
  type setRefundAccountResponse,
} from "../../../shared/mypage/refund.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { refundError } from "../../_lib/mypage/refundError.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "환불계좌를 저장하지 못했습니다.",
  logLabel: "mypage/refund-account",
  headers: { "Cache-Control": "no-store" },
});

export const refundAccount = userFactory
  .createApp()
  .post("/", guard, validate("json", setRefundAccountBody), async (c) => {
    const body = c.req.valid("json");
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_set_system_refund_account",
      {
        p_refund_request_id: body.refund_request_id,
        p_refund_bank: body.refund_bank,
        p_refund_account: body.refund_account,
        p_refund_holder: body.refund_holder,
        ...(body.account_parent_named !== undefined
          ? { p_account_parent_named: body.account_parent_named }
          : {}),
      },
    );
    if (error) throw refundError(error);
    return c.json({
      id: data.id,
      status: data.status,
    } satisfies z.output<typeof setRefundAccountResponse>);
  })
  .all("/", methodNotAllowed("POST"));
