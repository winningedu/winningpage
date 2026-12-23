// GET /api/site/faqs
//
// FAQ 페이지. 계약은 packages/shared/site/faqs.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): faqs_public_read.
//   옛 화면이 건 필터(select *, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import type { faqsResponse } from "@winning/shared/site/faqs.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";

const guard = publicRoute({
  unhandledMessage: "자주 묻는 질문을 불러오지 못했습니다.",
  logLabel: "site/faqs",
});

export const faqs = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await c.var
      .supabaseAdmin()
      .from("faqs")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof faqsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
