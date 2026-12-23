// GET /api/site/home-mentors?consent=1
//
// 홈과 콜멘토 멘토 카드. 계약은 packages/shared/site/home-mentors.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): home_mentor_strategies_public_read(is_active = true 또는 관리자).
//   활성 행만, sort_order 순. consent_confirmed 는 consent=1 일 때만 고른다(옛 화면이 스쿨멘토에서만 읽었다).

import {
  homeMentorsQuery,
  type homeMentorsResponse,
} from "@winning/shared/site/home-mentors.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";

const guard = publicRoute({
  unhandledMessage: "멘토 목록을 불러오지 못했습니다.",
  logLabel: "site/home-mentors",
});

export const homeMentors = publicFactory
  .createApp()
  .get("/", guard, validate("query", homeMentorsQuery), async (c) => {
    const { consent } = c.req.valid("query");
    const db = c.var.supabaseAdmin();
    const { data, error } =
      consent === "1"
        ? await db
            .from("home_mentor_strategies")
            .select(
              "id, mentor_name, badge, title_lines, photo_url, photo_layout, card_width, sort_order, consent_confirmed",
            )
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
        : await db
            .from("home_mentor_strategies")
            .select(
              "id, mentor_name, badge, title_lines, photo_url, photo_layout, card_width, sort_order",
            )
            .eq("is_active", true)
            .order("sort_order", { ascending: true });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof homeMentorsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
