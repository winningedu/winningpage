// GET /api/mypage/orders
// Authorization: Bearer <access_token>
//
// 마이페이지 결제 내역: 본인이 결제했거나 신청한 주문과, 본인이 낸 환불 신청. 계약은 packages/shared/mypage/orders.ts 다.
// 두 조회는 옛 브라우저 조회(useMyPageOrders)와 같다. 호출자 토큰의 클라이언트로 읽어 orders, refund_requests RLS 가 그대로 적용된다.
//   주문은 쌍 구조(sql/68)라 orders.user_id(결제자)와 student_profile_id(학생)를 OR 로 함께 본다.
//   가상계좌는 승인 직후 paid 가 아니라 waiting_deposit 이라 두 상태를 함께 읽는다. 부가세와 카드, 가상계좌, 간편결제, 현금영수증은
//   토스 승인 응답(orders.raw)의 필요한 값만 JSON 경로로 뽑는다(raw 전체는 행당 수 KB).
//   환불 신청도 두 축(student_profile_id, parent_profile_id)으로 함께 본다.
//
//   200 { orders, refunds }   401 UNAUTHENTICATED   500

import {
  myOrderStatusRow,
  type myOrdersResponse,
} from "@winning/shared/mypage/orders.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

type OrdersBody = z.output<typeof myOrdersResponse>;

type OrderRow = Omit<
  OrdersBody["orders"][number],
  "status_word" | "refunded_amount" | "max_refund_amount"
> & { user_id: string };

const guard = user({
  unhandledMessage: "결제 내역을 불러오지 못했습니다.",
  logLabel: "mypage/orders",
  headers: { "Cache-Control": "no-store" },
});

const ORDER_COLUMNS =
  "id, order_name, amount, paid_at, status, approval_status, approval_method, reject_reason, method, created_at, vat:raw->>vat, card:raw->card, virtual_account:raw->virtualAccount, easy_pay:raw->easyPay, cash_receipt:raw->cashReceipt, approved_at:raw->>approvedAt, order_items(name, list_price, price, quantity, product_id), list_amount, discount_amount, coupon_redemptions(discount_amount, voided_at, coupons(title)), user_id, payer_notice_state";

const REFUND_COLUMNS =
  "id, order_id, order_name, amount, gross_amount, reason, status, approval_status, student_profile_id, created_at, quote, order_item_ids, terms_version, account_parent_named, created_by_system, refund_bank, refund_account_rejected_at, user_id, parent_profile_id";

export const orders = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const client = createSupabaseUserClient(c.var.token);
    const me = c.var.user.id;
    const [orderRows, refundRows] = await Promise.all([
      client
        .from("orders")
        .select(ORDER_COLUMNS)
        // 동의만 한 주문은 결제자(user_id)가 학생이라 학부모는 parent_profile_id 로 찾는다. 학부모 결제 주문은 둘이 같아 결과가 같다.
        .or(`parent_profile_id.eq.${me},student_profile_id.eq.${me}`)
        .in("status", [
          "pending",
          "paid",
          "waiting_deposit",
          "canceled",
          "refunded",
        ])
        // waiting_deposit 은 paid_at 이 null 이라 paid_at 정렬이 불안정하다. created_at 은 항상 있다.
        .order("created_at", { ascending: false })
        .overrideTypes<OrderRow[], { merge: false }>(),
      client
        .from("refund_requests")
        .select(REFUND_COLUMNS)
        .or(`student_profile_id.eq.${me},parent_profile_id.eq.${me}`)
        .order("created_at", { ascending: false }),
    ]);
    if (orderRows.error) throw orderRows.error;
    if (refundRows.error) throw refundRows.error;
    // 상태 말과 환불 금액은 서버 함수가 매출 상세와 같은 규칙으로 정한다. 줄이 없는 주문(두 읽기 사이에 상태가 바뀜)은 상태를 지어내지 않고 빼고 기록한다.
    const statusByOrder = new Map<string, z.output<typeof myOrderStatusRow>>();
    if (orderRows.data.length > 0) {
      const { data, error } = await client.rpc("fn_my_order_status", {
        p_order_ids: orderRows.data.map((order) => order.id),
      });
      if (error) throw error;
      for (const row of myOrderStatusRow.array().parse(data)) {
        statusByOrder.set(row.order_id, row);
      }
    }
    const ordersWithStatus = orderRows.data.flatMap((order) => {
      const status = statusByOrder.get(order.id);
      if (!status) {
        console.error("mypage/orders: 상태 줄이 없는 주문을 뺍니다", order.id);
        return [];
      }
      const { user_id: payer, ...shown } = order;
      return {
        ...shown,
        // 안내를 못 받은 상태는 결제한 사람에게만 보인다(REV-02#1.16).
        payer_notice_state: payer === me ? order.payer_notice_state : null,
        status_word: status.status_word,
        refunded_amount: status.refunded_amount,
        max_refund_amount: status.max_refund_amount,
      };
    });
    // 관리자가 처리하려면 환불계좌가 있어야 하는 가상계좌 신청을 고른다(POST /api/mypage/refund-account).
    // 닫힌 주문에 들어온 입금의 시스템 신청(승인)은 학부모와 결제한 학생이 넣고, 토스가 계좌를 거절한 신청은 결제한 사람만 다시 넣는다(REV-02-1#2).
    // 은행 이름, 거절 시각, 결제자는 이 판정에만 쓰고 응답에 싣지 않는다.
    const virtualAccountOrders = new Map(
      orderRows.data
        .filter((order) => order.virtual_account !== null)
        .map((order) => [order.id, order.user_id]),
    );
    // 주문마다 가장 새 시스템 신청이 반려 상태일 때만 다시 신청할 수 있다(REV-02#1). 목록은 새것부터다.
    const latestSystemByOrder = new Map<string, number>();
    for (const row of refundRows.data) {
      if (row.created_by_system && !latestSystemByOrder.has(row.order_id)) {
        latestSystemByOrder.set(row.order_id, row.id);
      }
    }
    const refunds = refundRows.data.map(
      ({
        refund_bank,
        refund_account_rejected_at,
        user_id,
        parent_profile_id,
        ...refund
      }) => {
        const payer = virtualAccountOrders.get(refund.order_id);
        const isPayer = payer === me;
        const accountRejected =
          isPayer &&
          refund_account_rejected_at !== null &&
          ["approved", "processing"].includes(refund.status);
        const systemWithoutAccount =
          virtualAccountOrders.has(refund.order_id) &&
          (isPayer || refund.student_profile_id !== me) &&
          refund.created_by_system &&
          refund.status === "approved" &&
          refund_bank === null;
        return {
          ...refund,
          needs_refund_account: accountRejected || systemWithoutAccount,
          account_rejected: accountRejected,
          can_reapply:
            refund.status === "rejected" &&
            latestSystemByOrder.get(refund.order_id) === refund.id &&
            (user_id === me || parent_profile_id === me),
        };
      },
    );
    return c.json({
      orders: ordersWithStatus,
      refunds,
    } satisfies OrdersBody);
  })
  .all("/", methodNotAllowed("GET"));
