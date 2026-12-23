// GET /api/admission/guideline-resource?id=&columns=: 모집요강 자료 한 행의 고른 열. 없거나 비활성이면 404. 계약은 packages/shared/admission-public/guidelines.ts.
// RLS 거울: admission_university_resources_public_read (is_active = true 행만 anon). 옛 브라우저 호출에는 is_active 조건이 없었지만 RLS 가 같은 조건을 걸었다 (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  guidelineResourceQuery,
  type guidelineResourceResponse,
} from "@winning/shared/admission-public/guidelines.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "상세 자료를 불러오지 못했습니다.",
  logLabel: "admission/guideline-resource",
});

export const guidelineResource = publicFactory
  .createApp()
  .get("/", guard, validate("query", guidelineResourceQuery), async (c) => {
    const { id, columns } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_university_resources")
      .select<string, Record<string, unknown>>(columns)
      .eq("id", id)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound("상세 자료");
    return c.json({ item: data } satisfies z.output<
      typeof guidelineResourceResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
