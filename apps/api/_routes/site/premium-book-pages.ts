// GET /api/site/premium-book-pages
//
// 프리미엄 책자 뷰어. 계약은 packages/shared/site/premium-book-pages.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): premium_book_pages_public_read(using true).
//   옛 화면이 건 필터(id, sort_order, image_url 열, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import type { premiumBookPagesResponse } from "@winning/shared/site/premium-book-pages.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "프리미엄 책자 페이지를 불러오지 못했습니다.",
  logLabel: "site/premium-book-pages",
});

const COLUMNS = "id, sort_order, image_url";

export const premiumBookPages = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("premium_book_pages")
      .select(COLUMNS)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof premiumBookPagesResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
