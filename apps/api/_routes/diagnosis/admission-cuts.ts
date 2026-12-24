// GET /api/diagnosis/admission-cuts?universityKey&departmentKey&mainTrack&admissionTrack[&subjectReflection]
//
// 목표 대학 입결 컷 한 건. 활성 행 중 컷이 있는 가장 최근 연도 행을 server 가 고른다(apps/api/_lib/diagnosis/admissionCuts.ts). 계약은 packages/shared/diagnosis/admission-cuts.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료다(admission_results 읽기 정책 "Public read admission results": is_active = true 행을 anon 과 authenticated 에 준다).

import {
  admissionCutsQuery,
  type admissionCutsResponse,
} from "@winning/shared/diagnosis/admission-cuts.js";
import type { z } from "zod";
import { pickLatestCut } from "#api/_lib/diagnosis/admissionCuts.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "입결 컷을 불러오지 못했습니다.",
  logLabel: "diagnosis/admission-cuts",
});

export const admissionCuts = publicFactory
  .createApp()
  .get("/", guard, validate("query", admissionCutsQuery), async (c) => {
    const query = c.req.valid("query");
    const builder = c.var
      .supabaseAdmin()
      .from("admission_results")
      .select("result_year,grade_50,grade_70,variant_seq")
      .eq("is_active", true)
      .eq("university_key", query.universityKey)
      .eq("department_key", query.departmentKey)
      .eq("main_track", query.mainTrack)
      .eq("admission_track", query.admissionTrack);

    // 반영교과가 없으면 DB 의 null 행을 뜻한다(정본 43k 행은 전량 null).
    const { data, error } =
      query.subjectReflection !== undefined
        ? await builder.eq("subject_reflection", query.subjectReflection)
        : await builder.is("subject_reflection", null);
    if (error) throw error;

    return c.json({ cut: pickLatestCut(data ?? []) } satisfies z.output<
      typeof admissionCutsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
