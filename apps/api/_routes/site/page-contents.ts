// GET /api/site/page-contents
//
// 헤더와 푸터 메뉴 목록. 계약은 packages/shared/site/page-contents.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): page_contents_public_read, "Public can read active page contents"(is_active = true).
//   메뉴 칸만 고르고 활성 행만, menu_group_order 와 sort_order 순.

import type { pageContentsResponse } from "@winning/shared/site/page-contents.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "메뉴를 불러오지 못했습니다.",
  logLabel: "site/page-contents",
});

export const pageContents = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("page_contents")
      .select(
        "menu_group, menu_group_order, menu_label, title, slug, sort_order, is_active",
      )
      .eq("is_active", true)
      .order("menu_group_order", { ascending: true })
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof pageContentsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
