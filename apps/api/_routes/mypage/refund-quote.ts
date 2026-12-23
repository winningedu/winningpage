// GET /api/mypage/refund-quote?order_id=&order_item_ids=1,2
// Authorization: Bearer <access_token>
//
// 환불 금액 산정(미리보기). 계약은 packages/shared/mypage/refund.ts 다. fn_refund_quote 는 auth.uid() 로 본인 주문을 가리는 SECURITY DEFINER 함수라
// service_role 이 아니라 호출자 토큰의 클라이언트로 불러 함수 자신의 판정(소유 WC005, 결제 상태 WC006, 대상 항목 WC060)이 그대로 적용되게 한다.
// 읽기 전용이다(저장하지 않는다). 거부 사유는 SQLSTATE 를 problem code 로 싣는다(apps/api/_lib/mypage/refundError.ts).
//
//   200 { refund_amount, fee_amount, gross_amount, policy_code, scope, coupon_restore, lines }
//   400 VALIDATION_FAILED   401 UNAUTHENTICATED   403 WC005   409 WC006, WC060   500

import {
  refundQuoteLines,
  refundQuoteQuery,
  type refundQuoteResponse,
} from "@winning/shared/mypage/refund.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { refundError } from "#api/_lib/mypage/refundError.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

type RefundQuoteBody = z.output<typeof refundQuoteResponse>;

const guard = user({
  unhandledMessage: "환불 금액을 불러오지 못했습니다.",
  logLabel: "mypage/refund-quote",
  headers: { "Cache-Control": "no-store" },
});

export const refundQuote = userFactory
  .createApp()
  .get("/", guard, validate("query", refundQuoteQuery), async (c) => {
    const { order_id, order_item_ids } = c.req.valid("query");
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_refund_quote",
      {
        p_order_id: order_id,
        ...(order_item_ids ? { p_order_item_ids: order_item_ids } : {}),
      },
    );
    if (error) throw refundError(error);
    // RETURNS TABLE 이라 1행짜리 배열로 온다.
    const row = data[0];
    if (!row) throw new Error("fn_refund_quote 가 행을 돌려주지 않았습니다.");
    return c.json({
      refund_amount: row.refund_amount,
      fee_amount: row.fee_amount,
      gross_amount: row.gross_amount,
      policy_code: row.policy_code,
      scope: row.scope,
      coupon_restore: row.coupon_restore,
      // jsonb 라 화면이 쓰는 모양(계약)으로 읽는다. 모양이 다르면 500 이다.
      lines: refundQuoteLines.parse(row.lines),
    } satisfies RefundQuoteBody);
  })
  .all("/", methodNotAllowed("GET"));
