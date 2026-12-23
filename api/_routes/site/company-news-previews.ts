// GET /api/site/company-news-previews
//
// Home 회사소식 미리보기. 계약은 packages/shared/site/company-news-previews.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): company_news_public_read.
//   옛 화면이 건 필터(id, title, created_at, is_pinned, sort_order, category 열, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import {
  companyNewsPreviewsQuery,
  type companyNewsPreviewsResponse,
} from "@winning/shared/site/company-news-previews.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "회사소식을 불러오지 못했습니다.",
  logLabel: "site/company-news-previews",
});

const COLUMNS = "id, title, created_at, is_pinned, sort_order, category";

export const companyNewsPreviews = publicFactory
  .createApp()
  .get("/", guard, validate("query", companyNewsPreviewsQuery), async (c) => {
    const { limit } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("company_news")
      .select(COLUMNS)
      .eq("is_active", true)
      .order("is_pinned", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof companyNewsPreviewsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
