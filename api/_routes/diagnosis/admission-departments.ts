// GET /api/diagnosis/admission-departments?universityKey=...
//
// 대학 하나의 학과 목록. admission_result_department_index 를 이름순으로 읽는다. 계약은 packages/shared/diagnosis/admission-departments.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료다(admission_results 읽기 정책 "Public read admission results": is_active = true 행을 anon 과 authenticated 에 준다).

import {
  admissionDepartmentsQuery,
  type admissionDepartmentsResponse,
} from "@winning/shared/diagnosis/admission-departments.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "학과 목록을 불러오지 못했습니다.",
  logLabel: "diagnosis/admission-departments",
});

export const admissionDepartments = publicFactory
  .createApp()
  .get("/", guard, validate("query", admissionDepartmentsQuery), async (c) => {
    const { universityKey } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_result_department_index")
      .select("department_key,department_name")
      .eq("university_key", universityKey)
      .order("department_name", { ascending: true });
    if (error) throw error;

    const items = (data ?? []).map((row) => ({
      department_key: row.department_key,
      department_name: row.department_name,
    }));
    return c.json({ items } satisfies z.output<
      typeof admissionDepartmentsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
