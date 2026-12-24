// GET /api/admission/active-year: 대입모집요강 공개 연도. 값이 없거나 숫자가 아니면 404(상수로 채우지 않는다). 계약은 packages/shared/admission-public/settings.ts.
// RLS 거울: app_settings_public_read (USING true) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import type { activeYearResponse } from "@winning/shared/admission-public/settings.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "공개 연도를 불러오지 못했습니다.",
  logLabel: "admission/active-year",
});

export const activeYear = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("app_settings")
      .select("value")
      .eq("key", "admission_active_year")
      .maybeSingle();
    if (error) throw error;
    const year = Number(data?.value);
    if (!data || !Number.isFinite(year) || year <= 0) {
      throw notFound("공개 연도");
    }
    return c.json({ year } satisfies z.output<typeof activeYearResponse>);
  })
  .all("/", methodNotAllowed("GET"));
