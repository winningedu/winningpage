// GET /api/checkout/purchased-products
// Authorization: Bearer <access_token>
//
// 본인(student_profile_id)의 paid, waiting_deposit 주문에 담긴 상품 slug. 계약은 shared/checkout/purchased-products.ts 다.
// 학생당 1회 구매 상품(부산캠퍼스 특가)을 신청 화면에서 미리 감추는 용도라 판정은 화면이 한다. 정본은 fn_request_enrollment 의 WC066 이다.
// 호출자 토큰의 클라이언트로 읽어 orders 의 RLS 가 그대로 적용된다.
//
//   200 { items }   401 UNAUTHENTICATED   500

import type { z } from "zod";
import type { purchasedProductsResponse } from "../../../shared/checkout/purchased-products.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "구매 이력을 불러오지 못했습니다.",
  logLabel: "checkout/purchased-products",
  headers: { "Cache-Control": "no-store" },
});

export const purchasedProducts = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("orders")
      .select("id, order_items(product_slug)")
      .eq("student_profile_id", c.var.user.id)
      .in("status", ["paid", "waiting_deposit"]);
    if (error) throw error;

    return c.json({
      items: data.flatMap((order) =>
        order.order_items.map((item) => ({ product_slug: item.product_slug })),
      ),
    } satisfies z.output<typeof purchasedProductsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
