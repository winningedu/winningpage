// GET /api/mentor-apply/faq
//
// 멘토신청(/mentor-apply) 화면의 FAQ 문항과 섹션 카피. 로그인 없이 읽는다.
// RLS 거울(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql):
//   mentor_apply_faqs  정책 "mentor_apply_faqs public read" (SELECT, anon, authenticated) USING is_active = true
//   mentor_apply_copy  정책 "mentor_apply_copy public read" (SELECT, anon, authenticated) USING true
// 이 라우트는 service_role 이라 같은 범위를 직접 건다. 활성 문항만, 브라우저가 읽던 열만 준다.
// 정렬은 공지가 먼저, 그다음 sort_order 오름차순, 같으면 최근 것이 먼저다.

import type { z } from "zod";
import type { mentorApplyFaqResponseSchema } from "../../../shared/apply/mentor-apply-faq.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import type { Tables } from "../../../src/types/database.types.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";

type Response = z.output<typeof mentorApplyFaqResponseSchema>;
type FaqRow = Pick<
  Tables<"mentor_apply_faqs">,
  "question" | "answer" | "is_notice"
>;
type CopyRow = Pick<Tables<"mentor_apply_copy">, "copy_key" | "copy_value">;

const guard = publicRoute({
  unhandledMessage: "멘토 지원 안내를 불러오지 못했습니다.",
  logLabel: "mentor-apply-faq",
});

export const mentorApplyFaq = publicFactory
  .createApp()
  .get("/", guard, async (c) => {
    const supabase = c.var.supabaseAdmin();

    // 두 읽기는 서로 입력이 없어 함께 시작하고, 결과는 문항, 카피 순서로 본다.
    const faqRead = startEarly(
      supabase
        .from("mentor_apply_faqs")
        .select("question, answer, is_notice")
        .eq("is_active", true)
        .order("is_notice", { ascending: false })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false })
        .returns<FaqRow[]>(),
    );
    const copyRead = startEarly(
      supabase
        .from("mentor_apply_copy")
        .select("copy_key, copy_value")
        .returns<CopyRow[]>(),
    );

    const { data: faqs, error: faqError } = await faqRead;
    if (faqError) throw faqError;

    const { data: copy, error: copyError } = await copyRead;
    if (copyError) throw copyError;

    return c.json({ items: faqs ?? [], copy: copy ?? [] } satisfies Response);
  })
  .all("/", methodNotAllowed("GET"));
