// GET /api/mypage/pending-order-count
// Authorization: Bearer <access_token>
//
// 학부모의 결제 대기 주문 건수(마이페이지 결제 요청 탭 배지). 계약은 packages/shared/mypage/pending-order-count.ts 다.
// 옛 브라우저 조회와 같은 조건이다: parent_profile_id 가 본인, status 가 pending, approval_status 가 requested 또는 approved.
// 호출자 토큰의 클라이언트로 읽어 orders RLS 가 그대로 적용된다.
//
//   200 { count }   401 UNAUTHENTICATED   500

import type { pendingOrderCountResponse } from "@winning/shared/mypage/pending-order-count.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "결제 요청 건수를 불러오지 못했습니다.",
  logLabel: "mypage/pending-order-count",
  headers: { "Cache-Control": "no-store" },
});

export const pendingOrderCount = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { count, error } = await createSupabaseUserClient(c.var.token)
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("parent_profile_id", c.var.user.id)
      .eq("status", "pending")
      .in("approval_status", ["requested", "approved"])
      // 학부모가 동의만 한 주문은 학생의 결제를 기다리는 것이라 학부모의 "결제 요청" 수에서 뺀다.
      .eq("approval_method", "parent_pays");
    if (error) throw error;
    return c.json({
      count: count ?? 0,
    } satisfies z.output<typeof pendingOrderCountResponse>);
  })
  .all("/", methodNotAllowed("GET"));
