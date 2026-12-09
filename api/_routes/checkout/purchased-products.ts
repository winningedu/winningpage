// GET /api/checkout/purchased-products
// Authorization: Bearer <access_token>
//
// 본인(student_profile_id)의 paid, waiting_deposit 주문에 담긴 상품 slug. 계약은 shared/checkout/purchased-products.ts 다.
// 학생당 1회 구매 상품(부산캠퍼스 특가)을 신청 화면에서 미리 감추는 용도라 판정은 화면이 한다. 정본은 fn_request_enrollment 의 WC066 이다.
// 호출자 토큰의 클라이언트로 읽어 orders 의 RLS 가 그대로 적용된다.
//
//   200 { items }   401 UNAUTHENTICATED   500

import { z } from "zod";
import type { purchasedProductsResponse } from "../../../shared/checkout/purchased-products.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

interface StatusRpcClient {
  rpc: (
    name: "fn_my_order_status",
    args: { p_order_ids: string[] },
  ) => PromiseLike<{ data: unknown; error: Error | null }>;
}

// 입금 기한이 지난 가상계좌 주문은 status 가 waiting_deposit 으로 남아 있어도 입금 대기가 아니다. 상태 말은 서버 함수 fn_my_order_status 가 정한다(REV-01#12).
// 생성 타입(src/types/database.types.ts)은 이 함수를 아직 모르므로 rpc 경계에서만 타입을 풀고 돌려받은 값은 zod 로 검증한다.
const EXPIRED_WORD = "입금 기한 만료";
const statusRows = z.array(
  z.object({ order_id: z.string(), status_word: z.string().nullable() }),
);

const guard = user({
  unhandledMessage: "구매 이력을 불러오지 못했습니다.",
  logLabel: "checkout/purchased-products",
  headers: { "Cache-Control": "no-store" },
});

export const purchasedProducts = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const client = createSupabaseUserClient(c.var.token);
    const { data, error } = await client
      .from("orders")
      .select("id, status, order_items(product_slug)")
      .eq("student_profile_id", c.var.user.id)
      .in("status", ["paid", "waiting_deposit"]);
    if (error) throw error;

    const waitingIds = data
      .filter((order) => order.status === "waiting_deposit")
      .map((order) => order.id);
    const expired = new Set<string>();
    if (waitingIds.length > 0) {
      const { data: words, error: wordsError } = await (
        client as unknown as StatusRpcClient
      ).rpc("fn_my_order_status", { p_order_ids: waitingIds });
      if (wordsError) throw wordsError;
      for (const row of statusRows.parse(words)) {
        if (row.status_word === EXPIRED_WORD) expired.add(row.order_id);
      }
    }

    return c.json({
      items: data
        .filter((order) => !expired.has(order.id))
        .flatMap((order) =>
          order.order_items.map((item) => ({
            product_slug: item.product_slug,
          })),
        ),
    } satisfies z.output<typeof purchasedProductsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
