// GET /api/checkout/order?orderId=
// Authorization: Bearer <access_token>
//
// 결제 화면(학부모 결제, 재개)이 읽는 주문 한 건과 그 상품 목록. 계약은 packages/shared/checkout/order.ts 다.
// 읽기는 service_role 이 아니라 호출자 토큰의 클라이언트로 해 orders, order_items 의 RLS 가 그대로 적용된다.
// 주문이 없거나 RLS 로 안 보이면 같은 404 다. 진입 가능 여부(status, approval_status)는 화면이 판정한다.
//
//   200 { order, items, coupon_discount_amount }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   404 ORDER_NOT_FOUND   500

import { CHECKOUT_CODE } from "@winning/shared/checkout/codes.js";
import {
  checkoutOrderQuery,
  type checkoutOrderResponse,
} from "@winning/shared/checkout/order.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "결제 요청 정보를 불러오지 못했습니다.",
  logLabel: "checkout/order",
  headers: { "Cache-Control": "no-store" },
});

export const checkoutOrder = userFactory
  .createApp()
  .get("/", guard, validate("query", checkoutOrderQuery), async (c) => {
    const { orderId } = c.req.valid("query");
    const db = createSupabaseUserClient(c.var.token);

    const { data: order, error } = await db
      .from("orders")
      .select(
        "id, status, approval_status, approval_method, order_name, list_amount, discount_amount, amount, student_profile_id, requested_at, responded_at",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) {
      throw new ProblemError(
        404,
        "결제 요청을 찾을 수 없습니다.",
        CHECKOUT_CODE.ORDER_NOT_FOUND,
      );
    }

    const { data: items, error: itemsError } = await db
      .from("order_items")
      .select("id, name, list_price, price, quantity, product_id, service_key")
      .eq("order_id", orderId);
    if (itemsError) throw itemsError;

    // 취소되지 않은 쿠폰 사용 내역의 합. 승인된 주문의 discount_amount 에서 쿠폰분을 가르는 데 쓴다.
    const { data: redemptions, error: redemptionsError } = await db
      .from("coupon_redemptions")
      .select("discount_amount")
      .eq("order_id", orderId)
      .is("voided_at", null);
    if (redemptionsError) throw redemptionsError;
    const coupon_discount_amount = (redemptions ?? []).reduce(
      (sum, r) => sum + r.discount_amount,
      0,
    );

    return c.json({ order, items, coupon_discount_amount } satisfies z.output<
      typeof checkoutOrderResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
