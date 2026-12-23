// GET /api/admission/guideline-resource-index?year=: 연도별 모집요강 자료 목록(본문 없는 경량 뷰). 계약은 packages/shared/admission-public/guidelines.ts.
// RLS 거울: admission_university_resources_public_read (is_active = true 행만 anon, 뷰는 security_invoker) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  guidelineResourceIndexQuery,
  type guidelineResourceIndexResponse,
} from "@winning/shared/admission-public/guidelines.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "입시자료를 불러오지 못했습니다.",
  logLabel: "admission/guideline-resource-index",
});

export const guidelineResourceIndex = publicFactory
  .createApp()
  .get(
    "/",
    guard,
    validate("query", guidelineResourceIndexQuery),
    async (c) => {
      const { year } = c.req.valid("query");
      const { data, error } = await c.var
        .supabaseAdmin()
        .from("admission_university_resource_index")
        .select("*")
        .eq("is_active", true)
        .eq("admission_year", year);
      if (error) throw error;
      return c.json({ items: data ?? [] } satisfies z.output<
        typeof guidelineResourceIndexResponse
      >);
    },
  )
  .all("/", methodNotAllowed("GET"));
