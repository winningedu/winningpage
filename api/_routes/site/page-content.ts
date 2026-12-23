// GET /api/site/page-content?slug=...
//
// 세부 페이지와 회사소개 한 건. 계약은 packages/shared/site/page-content.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): page_contents_public_read, "Public can read active page contents"(is_active = true).
//   select * 와 slug, 활성 행 조건을 그대로 건다. 행이 없으면 404(옛 화면은 null 로 받아 "찾을 수 없음"을 보였다).

import {
  pageContentQuery,
  type pageContentResponse,
} from "@winning/shared/site/page-content.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "페이지를 불러오지 못했습니다.",
  logLabel: "site/page-content",
});

export const pageContent = publicFactory
  .createApp()
  .get("/", guard, validate("query", pageContentQuery), async (c) => {
    const { slug } = c.req.valid("query");
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("page_contents")
      .select("*")
      .eq("slug", slug)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound("페이지");
    return c.json(data satisfies z.output<typeof pageContentResponse>);
  })
  .all("/", methodNotAllowed("GET"));
