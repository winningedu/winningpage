// GET /api/board/admission-cases?category=: 활성 입시정보 글. category 가 없으면 수시와 정시를 함께 준다. 계약은 packages/shared/board/admission-cases.ts.
// RLS 거울: "Public can read active admission posts" (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  admissionCasesQuery,
  type admissionCasesResponse,
  CASE_CATEGORIES,
} from "@winning/shared/board/admission-cases.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "합격사례를 불러오지 못했습니다.",
  logLabel: "board/admission-cases",
});

export const admissionCases = publicFactory
  .createApp()
  .get("/", guard, validate("query", admissionCasesQuery), async (c) => {
    const { category } = c.req.valid("query");
    const base = c.var
      .supabaseAdmin()
      .from("admission_posts")
      .select("*")
      .eq("is_active", true);
    const { data, error } = await (category === undefined
      ? base.in("category", CASE_CATEGORIES)
      : base.eq("category", category)
    )
      .order("is_pinned", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof admissionCasesResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
