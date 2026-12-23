// GET /api/board/acceptance-rates?scope=: 활성 연도별 합격률. 모르는 scope 는 수시정시 표로 읽는다(옛 브라우저 규칙 그대로). 계약은 packages/shared/board/admission-cases.ts.
// RLS 거울: admission_acceptance_rates_public_read, special_highschool_acceptance_rates_public_read (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  acceptanceRatesQuery,
  type acceptanceRatesResponse,
} from "@winning/shared/board/admission-cases.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "합격률을 불러오지 못했습니다.",
  logLabel: "board/acceptance-rates",
});

export const acceptanceRates = publicFactory
  .createApp()
  .get("/", guard, validate("query", acceptanceRatesQuery), async (c) => {
    const { scope } = c.req.valid("query");
    const table =
      scope === "special-highschool"
        ? "special_highschool_acceptance_rates"
        : "admission_acceptance_rates";
    const { data, error } = await c.var
      .supabaseAdmin()
      .from(table)
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("year", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof acceptanceRatesResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
