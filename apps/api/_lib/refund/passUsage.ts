// 환불 창 "취소 상품"의 사용 횟수와 유효기간(REV-01-2#2). 주문 항목마다 이용권이 하나일 때만 낸다.
// 구성이 여럿인 항목을 한 줄에 어떻게 보일지는 정해지지 않아 싣지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@winning/core/db/database.types.js";
import type { passUsageSchema } from "@winning/shared/refund/contract.js";
import type { z } from "zod";

export type PassUsage = z.output<typeof passUsageSchema>;

/** 주문 항목 id 마다의 사용 횟수와 유효기간. 이용권이 여럿인 항목은 null 이다. 거두지 않은 이용권이 있으면 그것만 본다. */
export async function readPassUsage(
  db: SupabaseClient<Database>,
  orderId: string,
): Promise<Map<number, PassUsage | null>> {
  const { data, error } = await db
    .from("program_access_grants")
    .select(
      "order_item_id, granted_sessions, granted_months, validity_days, paid_amount, revoked_at, order_items(list_price), performance_credit_ledger(delta)",
    )
    .eq("order_id", orderId);
  if (error) throw new Error("program_access_grants read failed");
  // 값을 치른 항목에 덤으로 붙은 0원 부여는 환불 계산(fn_refund_quote)처럼 뺀다.
  const grants = (data ?? []).filter(
    (grant) =>
      !(grant.paid_amount === 0 && (grant.order_items?.list_price ?? 0) > 0),
  );
  const usage = new Map<number, PassUsage | null>();
  for (const itemId of new Set(grants.map((grant) => grant.order_item_id))) {
    const rows = grants.filter((grant) => grant.order_item_id === itemId);
    const live = rows.filter((row) => row.revoked_at === null);
    const [grant, ...others] = live.length > 0 ? live : rows;
    if (itemId === null || !grant) continue;
    if (others.length > 0) {
      usage.set(itemId, null);
      continue;
    }
    const total = grant.granted_sessions;
    usage.set(itemId, {
      used:
        total === null
          ? null
          : grant.performance_credit_ledger.reduce(
              (sum, entry) => sum - entry.delta,
              0,
            ),
      total,
      months: grant.granted_months,
      days: grant.validity_days,
    });
  }
  return usage;
}

/** 신청이 겨눈 항목(없으면 주문 전체)의 이용권이 하나일 때의 값. */
export async function readRequestPassUsage(
  db: SupabaseClient<Database>,
  orderId: string,
  itemIds: number[] | null,
): Promise<PassUsage | null> {
  const usage = await readPassUsage(db, orderId);
  const targeted = [...usage].filter(
    ([itemId]) => !itemIds || itemIds.includes(itemId),
  );
  return targeted.length === 1 ? (targeted[0]?.[1] ?? null) : null;
}
