// GET /api/board/admission-case?id=: 활성 입시정보 글 한 건. 없거나 비활성이면 404. 계약은 packages/shared/board/admission-cases.ts.
// RLS 거울: "Public can read active admission posts" (is_active = true 행만 anon) (supabase/migrations/20261123153447_utc_drop_legacy_kst.sql). 로그인 없이 읽고 활성 행만 준다. 관리자가 보던 비활성 행은 더 이상 이 화면에 나오지 않는다.

import {
  admissionCaseQuery,
  type admissionCaseResponse,
} from "@winning/shared/board/admission-cases.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "합격사례를 불러오지 못했습니다.",
  logLabel: "board/admission-case",
});

export const admissionCase = publicFactory
  .createApp()
  .get("/", guard, validate("query", admissionCaseQuery), async (c) => {
    const { id } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("admission_posts")
      .select("*")
      .eq("id", id)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound("합격사례");
    return c.json({ item: data } satisfies z.output<
      typeof admissionCaseResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
