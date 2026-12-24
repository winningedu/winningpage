// GET /api/admission/result-rows: 모집단위 하나의 입결 상세 행. 화면이 읽는 13열만 준다(31열 전량은 timeout 전례). 계약은 packages/shared/admission-public/results.ts.
// RLS 거울: "Public read admission results" (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  resultRowsQuery,
  type resultRowsResponse,
} from "@winning/shared/admission-public/results.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

// 화면이 읽는 13열. grade_85, grade_90 은 4단 컷 확장이 읽고, 신규 지표 열은 v1 화면이 쓰지 않아 뺀다.
const RESULT_COLUMNS =
  "result_year,university_name,department_name,main_track,screening_category,admission_track,quota,competition_rate,grade_50,grade_70,grade_85,grade_90,subject_reflection";

const guard = publicRoute({
  unhandledMessage: "입결 상세를 불러오지 못했습니다.",
  logLabel: "admission/result-rows",
});

export const resultRows = publicFactory
  .createApp()
  .get("/", guard, validate("query", resultRowsQuery), async (c) => {
    const { universityKey, departmentKey, years } = c.req.valid("query");
    // 정렬: main_track, admission_track, result_year. 표 행 순서가 그룹키의 최초 등장 순서라 이 순서가 계약이다.
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_results")
      .select(RESULT_COLUMNS)
      .eq("is_active", true)
      .eq("university_key", universityKey)
      .eq("department_key", departmentKey)
      .in("result_year", years)
      .order("main_track", { ascending: true })
      .order("admission_track", { ascending: true })
      .order("result_year", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof resultRowsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
