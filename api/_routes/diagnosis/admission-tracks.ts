// GET /api/diagnosis/admission-tracks?universityKey=...&departmentKey=...
//
// 학과 하나의 활성 입결 원본 행(전형 유형, 세부 전형명, 반영교과 파생용). 열은 옛 브라우저 코드가 고르던 6개뿐이다. 계약은 packages/shared/diagnosis/admission-tracks.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료다(admission_results 읽기 정책 "Public read admission results": is_active = true 행을 anon 과 authenticated 에 준다).

import {
  admissionTracksQuery,
  type admissionTracksResponse,
} from "@winning/shared/diagnosis/admission-tracks.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "입결 정보를 불러오지 못했습니다.",
  logLabel: "diagnosis/admission-tracks",
});

export const admissionTracks = publicFactory
  .createApp()
  .get("/", guard, validate("query", admissionTracksQuery), async (c) => {
    const { universityKey, departmentKey } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_results")
      .select(
        "result_year,main_track,admission_track,subject_reflection,grade_50,grade_70",
      )
      .eq("is_active", true)
      .eq("university_key", universityKey)
      .eq("department_key", departmentKey)
      .order("admission_track", { ascending: true })
      .order("result_year", { ascending: true });
    if (error) throw error;

    const items = (data ?? []).map((row) => ({
      result_year: row.result_year,
      main_track: row.main_track,
      admission_track: row.admission_track,
      subject_reflection: row.subject_reflection,
      grade_50: row.grade_50,
      grade_70: row.grade_70,
    }));
    return c.json({ items } satisfies z.output<typeof admissionTracksResponse>);
  })
  .all("/", methodNotAllowed("GET"));
