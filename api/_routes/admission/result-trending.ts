// GET /api/admission/result-trending?limit=: 관리자 큐레이션 학과. 계약은 packages/shared/admission-public/results.ts.
// RLS 거울: "Public read trending departments" (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  resultTrendingQuery,
  type resultTrendingResponse,
} from "@winning/shared/admission-public/results.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "뜨고 있는 학과를 불러오지 못했습니다.",
  logLabel: "admission/result-trending",
});

export const resultTrending = publicFactory
  .createApp()
  .get("/", guard, validate("query", resultTrendingQuery), async (c) => {
    const { limit } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("trending_departments")
      .select(
        "university_name,department_name,university_key,department_key,logo_url",
      )
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .limit(limit);
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof resultTrendingResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
