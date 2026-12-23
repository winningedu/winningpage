// GET /api/admission/app-setting?key=: app_settings 값 하나. 행이 없으면 value 는 null. 계약은 packages/shared/admission-public/settings.ts.
// RLS 거울: app_settings_public_read (USING true). 이 라우트는 PUBLIC_SETTING_KEYS 만 연다(더 좁다) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  appSettingQuery,
  type appSettingResponse,
} from "@winning/shared/admission-public/settings.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "설정을 불러오지 못했습니다.",
  logLabel: "admission/app-setting",
});

export const appSetting = publicFactory
  .createApp()
  .get("/", guard, validate("query", appSettingQuery), async (c) => {
    const { key } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("app_settings")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    if (error) throw error;
    return c.json({ value: data?.value ?? null } satisfies z.output<
      typeof appSettingResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
