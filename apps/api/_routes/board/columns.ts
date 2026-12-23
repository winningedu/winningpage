// GET /api/board/columns: 활성 칼럼(galleries) 전량 최신순. 계약은 packages/shared/board/columns.ts.
// RLS 거울: "Public can read active galleries", galleries_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import type { columnsResponse } from "@winning/shared/board/columns.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "칼럼을 불러오지 못했습니다.",
  logLabel: "board/columns",
});

export const columns = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    // select("*") 고정: category, view_count 같은 열이 없는 환경에서도 목록이 죽지 않아야 한다.
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("galleries")
      .select("*")
      .eq("is_active", true)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof columnsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
