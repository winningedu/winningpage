// GET /api/board/admission-case-logos: 활성 합격 대학 로고. 계약은 packages/shared/board/admission-cases.ts.
// RLS 거울: admission_case_logos_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import type { admissionCaseLogosResponse } from "@winning/shared/board/admission-cases.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "합격 대학 로고를 불러오지 못했습니다.",
  logLabel: "board/admission-case-logos",
});

export const admissionCaseLogos = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_case_logos")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof admissionCaseLogosResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
