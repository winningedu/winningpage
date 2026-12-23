// POST /api/checkout/coupon-by-code  { orderId, code, subtotal, studentProfileId? }
// Authorization: Bearer <access_token>
//
// 결제 화면에서 입력한 쿠폰 코드 조회. 계약은 packages/shared/checkout/coupon-by-code.ts 다.
// fn_coupon_by_code 는 auth.uid() 로 호출자를 정하는 STABLE SECURITY DEFINER 함수라 호출자 토큰의 클라이언트로 불러 함수 자신의 범위가 그대로 적용된다.
// 코드가 주소와 로그에 남지 않게 POST 본문으로 받는다. 상태를 바꾸지 않는 읽기라 Idempotency-Key 는 받지 않는다.
//
//   200 { items }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   405 METHOD_NOT_ALLOWED   500

import {
  couponByCodeBody,
  type couponByCodeResponse,
} from "@winning/shared/checkout/coupon-by-code.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "쿠폰 코드를 조회하지 못했습니다.",
  logLabel: "checkout/coupon-by-code",
  headers: { "Cache-Control": "no-store" },
});

export const couponByCode = userFactory
  .createApp()
  .post("/", guard, validate("json", couponByCodeBody), async (c) => {
    const { orderId, code, subtotal, studentProfileId } = c.req.valid("json");

    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_coupon_by_code",
      {
        p_code: code,
        p_subtotal: subtotal,
        ...(studentProfileId ? { p_student_profile_id: studentProfileId } : {}),
        p_order_id: orderId,
      },
    );
    if (error) throw error;

    return c.json({
      items: data.map((row) => ({
        id: row.id,
        title: row.title,
        discount_amount: row.discount_amount,
        min_amount: row.min_amount,
        valid_until: row.valid_until,
        is_active: row.is_active,
        eligible: row.eligible,
        reason: row.reason,
        owner_is_student: row.owner_is_student,
      })),
    } satisfies z.output<typeof couponByCodeResponse>);
  })
  .all("/", methodNotAllowed("POST"));
