// GET /api/board/special-highschool-cases: 활성 특목고 합격사례. 계약은 packages/shared/board/admission-cases.ts.
// RLS 거울: special_highschool_cases_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import type { specialHighschoolCasesResponse } from "@winning/shared/board/admission-cases.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "특목고 합격사례를 불러오지 못했습니다.",
  logLabel: "board/special-highschool-cases",
});

export const specialHighschoolCases = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("special_highschool_cases")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("year", { ascending: false })
      .order("created_at", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof specialHighschoolCasesResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
