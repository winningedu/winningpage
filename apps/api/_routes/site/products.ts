// GET /api/site/products?serviceKey=...
//
// 활성 상품 목록. 계약은 packages/shared/site/products.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): "products public read"(is_active = true).
//   옛 화면이 읽던 열만 고르고, 활성 행과 선택한 service_key 만, service_sort_order, sort_order, created_at 순.
//   주문 가능 여부(is_orderable)는 걸러내지 않고 행에 실어 보낸다.

import {
  productsQuery,
  type productsResponse,
} from "@winning/shared/site/products.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "상품을 불러오지 못했습니다.",
  logLabel: "site/products",
});

const COLUMNS =
  "id, service_key, service_name, service_desc, service_sort_order, sort_order, name, list_price, price, badge, is_recommended, is_active, is_orderable, tenant_id, sale_ends_at, display_ends_on, addon_only";

export const products = publicFactory
  .createApp()
  .get("/", guard, validate("query", productsQuery), async (c) => {
    const { serviceKey } = c.req.valid("query");
    const base = c.var
      .supabaseAdmin()
      .from("products")
      .select(COLUMNS)
      .eq("is_active", true)
      .order("service_sort_order", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    const { data, error } = await (serviceKey
      ? base.eq("service_key", serviceKey)
      : base);
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof productsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
