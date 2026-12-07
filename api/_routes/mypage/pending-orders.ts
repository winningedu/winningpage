// GET /api/mypage/pending-orders
// Authorization: Bearer <access_token>
//
// 학부모가 받은 결제 요청(결제 대기 주문) 목록. 계약은 shared/mypage/pending-orders.ts 다.
// 옛 브라우저 조회(ParentPaymentsTab)와 같은 조건이다: parent_profile_id 가 본인, status 가 pending, approval_status 가 requested 또는 approved, 최신순.
// 호출자 토큰의 클라이언트로 읽어 orders RLS 가 그대로 적용된다.
//
//   200 { items }   401 UNAUTHENTICATED   500

import type { z } from "zod";
import type { pendingOrdersResponse } from "../../../shared/mypage/pending-orders.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

type PendingOrdersBody = z.output<typeof pendingOrdersResponse>;

const guard = user({
  unhandledMessage: "결제 요청을 불러오지 못했습니다.",
  logLabel: "mypage/pending-orders",
  headers: { "Cache-Control": "no-store" },
});

// list_amount, discount_amount, coupon_redemptions 는 확인 모달의 원금, 할인 금액, 쿠폰 행 분해용이다.
const PENDING_COLUMNS =
  "id, order_name, amount, status, approval_status, approval_method, student_profile_id, created_at, order_items(name, list_price, price, quantity, product_id), list_amount, discount_amount, coupon_redemptions(discount_amount, voided_at, coupons(title))";

export const pendingOrders = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("orders")
      .select(PENDING_COLUMNS)
      .eq("parent_profile_id", c.var.user.id)
      .eq("status", "pending")
      .in("approval_status", ["requested", "approved"])
      .order("created_at", { ascending: false })
      .overrideTypes<PendingOrdersBody["items"], { merge: false }>();
    if (error) throw error;
    return c.json({ items: data } satisfies PendingOrdersBody);
  })
  .all("/", methodNotAllowed("GET"));
