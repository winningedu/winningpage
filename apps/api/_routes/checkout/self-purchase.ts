// GET /api/checkout/self-purchase
// Authorization: Bearer <access_token>
//
// 로그인한 학생이 본인 명의로 결제할 수 있는지 알려 신청 화면이 결제와 결제 요청 중 하나를 보여 주게 한다. 계약은 packages/shared/checkout/self-purchase.ts 다.
// 나이 계산은 DB 함수 fn_student_can_pay_alone 이 한다(service_role 만 실행할 수 있다). 인자는 항상 호출자 본인이다.
//
//   200 { eligible }   401 UNAUTHENTICATED   500

import type { selfPurchaseResponse } from "@winning/shared/checkout/self-purchase.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";

const guard = user({
  unhandledMessage: "결제 방법을 확인하지 못했어요.",
  logLabel: "checkout/self-purchase",
  headers: { "Cache-Control": "no-store" },
});

export const selfPurchase = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var.supabaseAdmin.rpc(
      "fn_student_can_pay_alone",
      { p_student_id: c.var.user.id },
    );
    if (error) throw error;
    return c.json({
      eligible: data === true,
    } satisfies z.output<typeof selfPurchaseResponse>);
  })
  .all("/", methodNotAllowed("GET"));
