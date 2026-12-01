// GET /api/site/company-news
//
// 회사소개 페이지 회사소식 전체. 계약은 shared/site/company-news.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): company_news_public_read.
//   옛 화면이 건 필터(select *, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import type { z } from "zod";
import type { companyNewsResponse } from "../../../shared/site/company-news.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "회사소식을 불러오지 못했습니다.",
  logLabel: "site/company-news",
});

export const companyNews = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("company_news")
      .select("*")
      .eq("is_active", true)
      .order("is_pinned", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof companyNewsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
