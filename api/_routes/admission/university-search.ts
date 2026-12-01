// GET /api/admission/university-search?term=: 목표 대학 검색(대학명 부분 일치, cut_type normal). 계약은 shared/admission-public/university-search.ts.
// RLS 거울: goal_university_cuts_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import type { z } from "zod";
import {
  UNIVERSITY_SEARCH_LIMIT,
  universitySearchQuery,
  type universitySearchResponse,
} from "../../../shared/admission-public/university-search.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { validate } from "../../_lib/hono/validate.js";

/** ilike 패턴 특수문자(%, _, \\) 이스케이프. 입력을 패턴에 그대로 꽂아도 안전하게 한다. */
function escapeIlikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const guard = publicRoute({
  unhandledMessage: "대학 검색에 실패했습니다.",
  logLabel: "admission/university-search",
});

export const universitySearch = publicFactory
  .createApp()
  .get("/", guard, validate("query", universitySearchQuery), async (c) => {
    const { term } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("goal_university_cuts")
      .select("university_name, department_name")
      .eq("is_active", true)
      .eq("cut_type", "normal")
      .ilike("university_name", `%${escapeIlikePattern(term)}%`)
      .order("university_name", { ascending: true })
      .order("department_name", { ascending: true })
      .limit(UNIVERSITY_SEARCH_LIMIT);
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof universitySearchResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
