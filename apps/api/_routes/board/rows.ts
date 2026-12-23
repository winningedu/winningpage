// GET /api/board/rows?source=company_news|notices: 게시판 활성 글 전량. 계약은 packages/shared/board/rows.ts.
// RLS 거울: company_news_public_read, "Public can read active notices" (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import { boardRowsQuery } from "@winning/shared/board/rows.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "게시글을 불러오지 못했습니다.",
  logLabel: "board/rows",
});

export const boardRows = publicFactory
  .createApp()
  .get("/", guard, validate("query", boardRowsQuery), async (c) => {
    const { source } = c.req.valid("query");
    // select("*") 고정: 열을 나열하면 마이그레이션 전 환경에서 목록이 통째로 죽는다.
    const { data, error } = await c.var
      .supabaseAdmin()
      .from(source)
      .select("*")
      .eq("is_active", true)
      .order("is_pinned", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) throw error;
    return c.json({ items: data ?? [] });
  })
  .all("/", methodNotAllowed("GET"));
