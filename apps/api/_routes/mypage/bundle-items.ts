// GET /api/mypage/bundle-items?product_ids=a,b&order_id=o
// Authorization: Bearer <access_token>
//
// 번들 상품의 구성 내역. 계약은 packages/shared/mypage/bundle-items.ts 다.
// 옛 브라우저 조회와 같은 조건이다: bundle_items 에서 product_id 가 요청한 번호 중 하나인 행. 호출자 토큰의 클라이언트로 읽어 RLS 가 그대로 적용된다.
// 화면이 읽는 칸(상품, 서비스, 기간, 회차, 개별 정가)만 싣는다. 번들이 아닌 상품은 행이 없다.
// order_id 가 있으면 그 주문 줄에 저장한 산 때의 구성(order_items.entitlement_snapshot)을 먼저 쓴다.
//
//   200 { items }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   500

import {
  bundleItemsQuery,
  type bundleItemsResponse,
  soldTerms,
} from "@winning/shared/mypage/bundle-items.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "구성 내역을 불러오지 못했습니다.",
  logLabel: "mypage/bundle-items",
  headers: { "Cache-Control": "no-store" },
});

export const bundleItems = userFactory
  .createApp()
  .get("/", guard, validate("query", bundleItemsQuery), async (c) => {
    const { product_ids, order_id } = c.req.valid("query");
    const client = createSupabaseUserClient(c.var.token);

    // 팔린 패키지는 산 때의 구성을 보인다(PRD-04#5.10). 저장본이 없는 옛 주문 줄과 카탈로그는 지금 구성을 읽는다.
    const sold: z.output<typeof bundleItemsResponse>["items"] = [];
    const snapshotted = new Set<string>();
    if (order_id) {
      const lines = await client
        .from("order_items")
        .select("product_id, entitlement_snapshot")
        .eq("order_id", order_id);
      if (lines.error) throw lines.error;
      for (const line of lines.data) {
        const productId = line.product_id;
        if (!productId || line.entitlement_snapshot === null) continue;
        snapshotted.add(productId);
        const { components } = soldTerms.parse(line.entitlement_snapshot);
        for (const component of components ?? []) {
          sold.push({ product_id: productId, ...component });
        }
      }
    }

    const current = product_ids.filter((id) => !snapshotted.has(id));
    if (current.length === 0) return c.json({ items: sold });

    const { data, error } = await client
      .from("bundle_items")
      .select(
        "product_id, program_key, duration_months, session_quota, list_price",
      )
      .in("product_id", current);
    if (error) throw error;
    return c.json({
      items: [...sold, ...data],
    } satisfies z.output<typeof bundleItemsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
