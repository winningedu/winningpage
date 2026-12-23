// GET /api/site/banners
//
// Home 히어로 배너. 계약은 packages/shared/site/banners.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): banners_public_select_active, banners_public_read(is_active = true 또는 관리자).
//   옛 화면이 건 필터(id, title, highlight, image_url, button_text, button_link, sort_order, is_active, display_seconds, start_date, end_date, tenant_id 열, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import type { bannersResponse } from "@winning/shared/site/banners.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "배너를 불러오지 못했습니다.",
  logLabel: "site/banners",
});

const COLUMNS =
  "id, title, highlight, image_url, button_text, button_link, sort_order, is_active, display_seconds, start_date, end_date, tenant_id";

export const banners = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("banners")
      .select(COLUMNS)
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof bannersResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
