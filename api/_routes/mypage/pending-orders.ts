// GET /api/mypage/pending-orders
// Authorization: Bearer <access_token>
//
// 학부모가 받은 결제 요청(결제 대기 주문) 목록. 계약은 packages/shared/mypage/pending-orders.ts 다.
// 옛 브라우저 조회(ParentPaymentsTab)와 같은 조건이다: parent_profile_id 가 본인, status 가 pending, approval_status 가 requested 또는 approved, 최신순.
// 학부모 본인 몫 주문(approval_method self, student_profile_id 가 본인, parent_profile_id 없음)도 같이 담는다. 본인 몫은 student_can_pay_alone 이 false 다.
// 호출자 토큰의 클라이언트로 읽어 orders RLS 가 그대로 적용된다.
// 각 요청에 student_can_pay_alone 을 붙인다. RLS 로 걸러진 행의 자녀(student_profile_id)마다 한 번씩 서비스 롤로 fn_is_linked_pair 로 연결을 확인하고, 연결돼 있을 때만 fn_student_can_pay_alone 을 부른다(나이 계산은 DB 에서만 한다). 연결이 끊겼으면 false 다.
//
//   200 { items }   401 UNAUTHENTICATED   500

import type { pendingOrdersResponse } from "@winning/shared/mypage/pending-orders.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

type PendingOrdersBody = z.output<typeof pendingOrdersResponse>;
type PendingRow = Omit<
  PendingOrdersBody["items"][number],
  "student_can_pay_alone"
>;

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
      .or(
        `parent_profile_id.eq.${c.var.user.id},and(approval_method.eq.self,student_profile_id.eq.${c.var.user.id})`,
      )
      .eq("status", "pending")
      .in("approval_status", ["requested", "approved"])
      .order("created_at", { ascending: false })
      .overrideTypes<PendingRow[], { merge: false }>();
    if (error) throw error;
    const studentIds = [...new Set(data.map((row) => row.student_profile_id))];
    const answers = await Promise.all(
      studentIds.map(async (id) => {
        // 학부모 본인 몫(self) 주문은 자녀가 아니라 본인이라 연결도 나이도 묻지 않는다.
        if (id === c.var.user.id) return [id, false] as const;
        // 연결이 끊긴 자녀의 나이대는 옛 요청을 쥔 학부모에게도 알리지 않는다.
        const { data: linked, error: linkError } =
          await c.var.supabaseAdmin.rpc("fn_is_linked_pair", {
            p_a: id,
            p_b: c.var.user.id,
          });
        if (linkError) throw linkError;
        if (linked !== true) return [id, false] as const;
        const { data: canPay, error: rpcError } = await c.var.supabaseAdmin.rpc(
          "fn_student_can_pay_alone",
          { p_student_id: id },
        );
        if (rpcError) throw rpcError;
        return [id, canPay === true] as const;
      }),
    );
    const canPayAlone = new Map(answers);
    const items = data.map((row) => ({
      ...row,
      student_can_pay_alone: canPayAlone.get(row.student_profile_id) === true,
    }));
    return c.json({ items } satisfies PendingOrdersBody);
  })
  .all("/", methodNotAllowed("GET"));
