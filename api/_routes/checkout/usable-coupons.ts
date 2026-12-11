// GET /api/checkout/usable-coupons?orderId=&subtotal=&studentProfileId= (orderId 는 주문이 아직 없으면 생략)
// Authorization: Bearer <access_token>
//
// 결제 화면 쿠폰 목록. 계약은 shared/checkout/usable-coupons.ts 다.
// fn_usable_coupons 는 auth.uid() 로 호출자를 정하는 SECURITY DEFINER 함수라 service_role 이 아니라 호출자 토큰의 클라이언트로 불러
// 함수 자신의 범위(본인이 그 학생이거나 학부모인지, WC030)가 그대로 적용되게 한다. 인자는 화면이 지금 넘기는 값 그대로다(주문 금액, 학생, 주문 id).
// 중복 사용 여부(stackable)는 RPC 반환에 없어 활성 쿠폰 카탈로그(coupons public read)에서 따로 읽는다. 이 읽기가 실패해도 목록은 주고 stackable 은 비운다.
//
//   200 { items, stackable }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   500

import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";
import {
  usableCouponsQuery,
  type usableCouponsResponse,
} from "#shared/checkout/usable-coupons.js";

const guard = user({
  unhandledMessage: "쿠폰을 불러오지 못했습니다.",
  logLabel: "checkout/usable-coupons",
  headers: { "Cache-Control": "no-store" },
});

export const usableCoupons = userFactory
  .createApp()
  .get("/", guard, validate("query", usableCouponsQuery), async (c) => {
    const { orderId, subtotal, studentProfileId } = c.req.valid("query");
    const db = createSupabaseUserClient(c.var.token);

    const { data, error } = await db.rpc("fn_usable_coupons", {
      p_subtotal: subtotal,
      ...(studentProfileId ? { p_student_profile_id: studentProfileId } : {}),
      ...(orderId ? { p_order_id: orderId } : {}),
    });
    if (error) throw error;

    const { data: flags, error: flagError } = await db
      .from("coupons")
      .select("id, stackable")
      .eq("is_active", true);
    if (flagError) {
      console.warn(
        "checkout/usable-coupons 중복 사용 여부 조회 실패:",
        flagError,
      );
    }

    const stackable: Record<string, boolean> = {};
    for (const row of flags ?? []) stackable[row.id] = row.stackable;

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
      stackable,
    } satisfies z.output<typeof usableCouponsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
