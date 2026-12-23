// GET /api/board/column-categories: 활성 칼럼 카테고리 label. 계약은 packages/shared/board/columns.ts.
// RLS 거울: "column_categories public read" (is_active 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import type { columnCategoriesResponse } from "@winning/shared/board/columns.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "칼럼 카테고리를 불러오지 못했습니다.",
  logLabel: "board/column-categories",
});

export const columnCategories = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("column_categories")
      .select("label")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("label", { ascending: true });
    if (error) throw error;
    return c.json({
      items: (data ?? []).map((row) => row.label),
    } satisfies z.output<typeof columnCategoriesResponse>);
  })
  .all("/", methodNotAllowed("GET"));
