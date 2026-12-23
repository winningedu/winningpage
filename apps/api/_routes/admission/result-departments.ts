// GET /api/admission/result-departments?universityKey=: 대학 하나의 모집단위 인덱스(키, 이름, 전형 트랙). 계약은 packages/shared/admission-public/results.ts.
// RLS 거울: "Public read admission results" (admission_results.is_active = true 행만 anon, 뷰는 security_invoker) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  resultDepartmentsQuery,
  type resultDepartmentsResponse,
} from "@winning/shared/admission-public/results.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "모집단위 목록을 불러오지 못했습니다.",
  logLabel: "admission/result-departments",
});

export const resultDepartments = publicFactory
  .createApp()
  .get("/", guard, validate("query", resultDepartmentsQuery), async (c) => {
    const { universityKey } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_result_department_index")
      .select("department_key,department_name,tracks")
      .eq("university_key", universityKey)
      .order("department_name", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof resultDepartmentsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
