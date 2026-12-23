// POST /api/checkout/parent-purchase  { userId, items: [{ id, quantity? }], couponIds? }
// Authorization: Bearer <access_token>   Idempotency-Key: <uuid>   X-Time-Zone: <IANA>
//
// 학부모가 본인 또는 연결된 자녀를 위해 학생 요청 없이 결제할 주문을 만든다. 계약은 packages/shared/checkout/parent-purchase.ts 다.
// fn_parent_create_purchase 는 auth.uid() 가 학부모인지 직접 검사하는 SECURITY DEFINER 함수라 호출자 토큰의 클라이언트로 부른다.
// 본인 구매(userId 가 본인)는 학습진단과 성장설계만, 쿠폰 없이. 자녀용은 연결된 자녀에게만, 쿠폰은 함수 안에서 적용한다.
// orders, order_items 를 새로 만드는 돈이 걸린 쓰기라 Idempotency-Key 가 필수다.
//
//   200 { orderId, orderName, listAmount, discountAmount, amount }
//   400 VALIDATION_FAILED, IDEMPOTENCY_KEY_REQUIRED, TIME_ZONE_REQUIRED   401 UNAUTHENTICATED   403 NOT_ORDER_PARENT, CHILD_NOT_LINKED
//   405 METHOD_NOT_ALLOWED   409 PURCHASE_PRODUCT_NOT_ALLOWED, PURCHASE_COUPON_NOT_ALLOWED, IDEMPOTENCY_KEY_IN_FLIGHT   422 IDEMPOTENCY_KEY_MISMATCH   500

import {
  parentPurchaseBody,
  type parentPurchaseResponse,
} from "@winning/shared/checkout/parent-purchase.js";
import type { z } from "zod";
import {
  PARENT_PURCHASE_PROBLEMS,
  rpcProblem,
} from "#api/_lib/checkout/rpcProblem.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

const guard = user({
  unhandledMessage: "결제 요청을 만들지 못했어요.",
  logLabel: "checkout/parent-purchase",
  headers: { "Cache-Control": "no-store" },
});

export const parentPurchase = userFactory
  .createApp()
  .post(
    "/",
    guard,
    // 새 주문은 곧바로 토스 결제창으로 가고 결제 확정(confirm-payment)이 시간대를 요구한다. 멱등 키를 쓰기 전에 걸러 400 이 키에 묶이지 않게 한다.
    async (c, next) => {
      if (!c.var.timeZone) throw new TimeZoneRequiredError();
      await next();
    },
    idempotency(),
    validate("json", parentPurchaseBody),
    async (c) => {
      const { userId, items, couponIds } = c.req.valid("json");

      const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
        "fn_parent_create_purchase",
        {
          p_user_id: userId,
          p_items: items.map((item) => ({
            product_id: item.id,
            quantity: item.quantity ?? 1,
          })),
          p_coupon_ids: couponIds ?? [],
        },
      );
      if (error) rpcProblem(error, PARENT_PURCHASE_PROBLEMS);
      const row = data?.[0];
      if (!row) throw new Error("fn_parent_create_purchase returned no row");

      return c.json({
        orderId: row.order_id,
        orderName: row.order_name,
        listAmount: row.list_amount,
        discountAmount: row.discount_amount,
        amount: row.amount,
      } satisfies z.output<typeof parentPurchaseResponse>);
    },
  )
  .all("/", methodNotAllowed("POST"));
