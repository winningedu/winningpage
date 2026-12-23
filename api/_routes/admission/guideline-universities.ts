// GET /api/admission/guideline-universities: 활성 모집요강 대학. 계약은 packages/shared/admission-public/guidelines.ts.
// RLS 거울: admission_universities_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import type { guidelineUniversitiesResponse } from "@winning/shared/admission-public/guidelines.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "대학 목록을 불러오지 못했습니다.",
  logLabel: "admission/guideline-universities",
});

export const guidelineUniversities = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_universities")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof guidelineUniversitiesResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
