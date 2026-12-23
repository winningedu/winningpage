// GET /api/site/home-side-banners
//
// Home 우측 배너. 계약은 packages/shared/site/home-side-banners.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): home_side_banners_public_read.
//   옛 화면이 건 필터(select *, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import {
  homeSideBannersQuery,
  type homeSideBannersResponse,
} from "@winning/shared/site/home-side-banners.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "우측 배너를 불러오지 못했습니다.",
  logLabel: "site/home-side-banners",
});

export const homeSideBanners = publicFactory
  .createApp()
  .get("/", guard, validate("query", homeSideBannersQuery), async (c) => {
    const { today } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("home_side_banners")
      .select("*")
      .eq("is_active", true)
      .or(`start_date.is.null,start_date.lte.${today}`)
      .or(`end_date.is.null,end_date.gte.${today}`)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof homeSideBannersResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
