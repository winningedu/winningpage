// POST /api/checkout/agree-payment-terms
// Authorization: Bearer <access_token>
//
// 결제 약관 3종 동의 기록. 계약은 packages/shared/checkout/agree-payment-terms.ts 다.
// fn_agree_payment_terms 는 auth.uid() 로 본인을 정하는 SECURITY DEFINER 함수라 호출자 토큰의 클라이언트로 부른다.
// user_term_agreements 에 (user_id, term_id) 충돌 시 agreed=true 로 덮어쓰는 upsert 라 여러 번 불러도 결과가 같고 돈, 이용횟수, 쿠폰을 바꾸지 않는다.
// 그래서 Idempotency-Key 를 받지 않는다. 화면은 실제 청구 전에 이 호출을 먼저 끝내고, 실패하면 결제를 진행하지 않는다.
//
//   200 { agreed: true }   401 UNAUTHENTICATED   405 METHOD_NOT_ALLOWED   500

import type { agreePaymentTermsResponse } from "@winning/shared/checkout/agree-payment-terms.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "결제 약관 동의를 기록하지 못했습니다.",
  logLabel: "checkout/agree-payment-terms",
  headers: { "Cache-Control": "no-store" },
});

export const agreePaymentTerms = userFactory
  .createApp()
  .post("/", guard, async (c) => {
    const { error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_agree_payment_terms",
    );
    if (error) throw error;
    return c.json({ agreed: true } satisfies z.output<
      typeof agreePaymentTermsResponse
    >);
  })
  .all("/", methodNotAllowed("POST"));
