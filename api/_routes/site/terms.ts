// GET /api/site/terms?codes=a,b
//
// 약관 본문. 계약은 packages/shared/site/terms.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): "terms public read"(is_active = true 또는 관리자).
//   code in (...) 과 is_active = true 를 그대로 걸고, 옛 화면이 읽던 다섯 칸만 고른다.

import { termsQuery, type termsResponse } from "@winning/shared/site/terms.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "약관을 불러오지 못했습니다.",
  logLabel: "site/terms",
});

export const terms = publicFactory
  .createApp()
  .get("/", guard, validate("query", termsQuery), async (c) => {
    const codes = c.req
      .valid("query")
      .codes.split(",")
      .map((code) => code.trim())
      .filter((code) => code !== "");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("terms")
      .select("code, title, content, effective_from, route")
      .in("code", codes)
      .eq("is_active", true);
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof termsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
