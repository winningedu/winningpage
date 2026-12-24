// GET /api/admission/university-departments?name=: 대학명 정확 일치의 학과 이름(중복, 빈 값 제거, 이름순). 계약은 packages/shared/admission-public/university-search.ts.
// RLS 거울: goal_university_cuts_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  UNIVERSITY_DEPARTMENTS_LIMIT,
  universityDepartmentsQuery,
  type universityDepartmentsResponse,
} from "@winning/shared/admission-public/university-search.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "학과 목록을 불러오지 못했습니다.",
  logLabel: "admission/university-departments",
});

export const universityDepartments = publicFactory
  .createApp()
  .get("/", guard, validate("query", universityDepartmentsQuery), async (c) => {
    const { name } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("goal_university_cuts")
      .select("department_name")
      .eq("is_active", true)
      .eq("cut_type", "normal")
      .eq("university_name", name)
      .order("department_name", { ascending: true })
      .limit(UNIVERSITY_DEPARTMENTS_LIMIT);
    if (error) throw error;
    const items = [
      ...new Set(
        (data ?? [])
          .map((row) => (row.department_name ?? "").trim())
          .filter((value) => value !== ""),
      ),
    ];
    return c.json({ items } satisfies z.output<
      typeof universityDepartmentsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
