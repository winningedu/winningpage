// GET /api/diagnosis/admission-universities
//
// 학습진단 스텝5 대학 목록. admission_result_university_index 를 이름순으로 읽는다. 계약은 packages/shared/diagnosis/admission-universities.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료다(admission_results 읽기 정책 "Public read admission results": is_active = true 행을 anon 과 authenticated 에 준다).

import type { admissionUniversitiesResponse } from "@winning/shared/diagnosis/admission-universities.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "대학 목록을 불러오지 못했습니다.",
  logLabel: "diagnosis/admission-universities",
});

export const admissionUniversities = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_result_university_index")
      .select("university_key,university_name")
      .order("university_name", { ascending: true });
    if (error) throw error;

    const items = (data ?? []).map((row) => ({
      university_key: row.university_key,
      university_name: row.university_name,
    }));
    return c.json({ items } satisfies z.output<
      typeof admissionUniversitiesResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
