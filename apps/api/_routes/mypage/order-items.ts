// GET /api/mypage/order-items?order_id=
// Authorization: Bearer <access_token>
//
// 주문 항목의 상품(order_item_id 와 product_id). 환불 모달이 구성 이용권 내역을 찾는 열쇠다. 계약은 packages/shared/mypage/refund.ts 다.
// 옛 브라우저 조회와 같은 조건이다: order_items 에서 order_id 가 요청한 주문인 행. 호출자 토큰의 클라이언트로 읽어 order_items RLS(주문 당사자만)가 그대로 적용된다.
//
//   200 { items }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   500

import {
  orderItemsQuery,
  type orderItemsResponse,
} from "@winning/shared/mypage/refund.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "주문 항목을 불러오지 못했습니다.",
  logLabel: "mypage/order-items",
  headers: { "Cache-Control": "no-store" },
});

export const orderItems = userFactory
  .createApp()
  .get("/", guard, validate("query", orderItemsQuery), async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("order_items")
      .select("id, product_id")
      .eq("order_id", c.req.valid("query").order_id);
    if (error) throw error;
    return c.json({
      items: data,
    } satisfies z.output<typeof orderItemsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
