// GET /api/site/popups
//
// Home 팝업. 계약은 packages/shared/site/popups.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): popups_public_read.
//   옛 화면이 건 필터(id, title, url, image_url, mobile_image_url, open_new_window, start_date, end_date, sort_order, is_active 열, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import {
  popupsQuery,
  type popupsResponse,
} from "@winning/shared/site/popups.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "팝업을 불러오지 못했습니다.",
  logLabel: "site/popups",
});

const COLUMNS =
  "id, title, url, image_url, mobile_image_url, open_new_window, start_date, end_date, sort_order, is_active";

export const popups = publicFactory
  .createApp()
  .get("/", guard, validate("query", popupsQuery), async (c) => {
    const { today, site } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("popups")
      .select(COLUMNS)
      .eq("is_active", true)
      .eq("target_site", site ? "프리미엄" : "본 사이트")
      .or(`start_date.is.null,start_date.lte.${today}`)
      .or(`end_date.is.null,end_date.gte.${today}`)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof popupsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
