// GET /api/mypage/bundle-items?product_ids=a,b
// Authorization: Bearer <access_token>
//
// 번들 상품의 구성 내역. 계약은 shared/mypage/bundle-items.ts 다.
// 옛 브라우저 조회와 같은 조건이다: bundle_items 에서 product_id 가 요청한 번호 중 하나인 행. 호출자 토큰의 클라이언트로 읽어 RLS 가 그대로 적용된다.
// 화면이 읽는 칸(상품, 서비스, 기간, 회차)만 싣는다. 번들이 아닌 상품은 행이 없다.
//
//   200 { items }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   500

import type { z } from "zod";
import {
  bundleItemsQuery,
  type bundleItemsResponse,
} from "../../../shared/mypage/bundle-items.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "구성 내역을 불러오지 못했습니다.",
  logLabel: "mypage/bundle-items",
  headers: { "Cache-Control": "no-store" },
});

export const bundleItems = userFactory
  .createApp()
  .get("/", guard, validate("query", bundleItemsQuery), async (c) => {
    const { product_ids } = c.req.valid("query");
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("bundle_items")
      .select("product_id, program_key, duration_months, session_quota")
      .in("product_id", product_ids);
    if (error) throw error;
    return c.json({
      items: data,
    } satisfies z.output<typeof bundleItemsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
