// GET /api/checkout/payment-agreement
// Authorization: Bearer <access_token>
//
// 결제 약관 3종(refund_notice, payment_terms, payment_consent)에 본인이 모두 동의한 적이 있는지. 계약은 packages/shared/checkout/payment-agreement.ts 다.
// 호출자 토큰의 클라이언트로 읽어 user_term_agreements 의 own read RLS 가 본인 행만 돌려준다. 활성 약관이 3종이고 전부 agreed=true 일 때만 true 다.
//
//   200 { agreed }   401 UNAUTHENTICATED   500

import type { paymentAgreementResponse } from "@winning/shared/checkout/payment-agreement.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const PAYMENT_TERM_CODES = [
  "refund_notice",
  "payment_terms",
  "payment_consent",
];

const guard = user({
  unhandledMessage: "결제 약관 동의 상태를 불러오지 못했습니다.",
  logLabel: "checkout/payment-agreement",
  headers: { "Cache-Control": "no-store" },
});

export const paymentAgreement = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("terms")
      .select("code, user_term_agreements(agreed)")
      .in("code", PAYMENT_TERM_CODES)
      .eq("is_active", true);
    if (error) throw error;

    const agreed =
      data.length === PAYMENT_TERM_CODES.length &&
      data.every((term) =>
        term.user_term_agreements.some((row) => row.agreed === true),
      );
    return c.json({ agreed } satisfies z.output<
      typeof paymentAgreementResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
