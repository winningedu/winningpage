// GET /api/site/popups
//
// Home 팝업. 계약은 packages/shared/site/popups.ts.
// 로그인 없이 읽는다. 옛 브라우저 호출이 anon 으로도 읽던 공개 자료만 준다.
// 대상 사이트(target_site)는 화면이 보낸 site 로, 대상 역할(target_role)은 로그인 정보로만 거른다. 요청 값의 역할은 읽지 않는다.
// RLS 정책(supabase/migrations/20261123153447_utc_drop_legacy_kst.sql): popups_public_read.
//   옛 화면이 건 필터(id, title, url, image_url, mobile_image_url, open_new_window, start_date, end_date, sort_order, is_active 열, 활성 행 조건, 정렬)를 그대로 건다. 어떤 열도 더 넓히지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  popupsQuery,
  type popupsResponse,
} from "@winning/shared/site/popups.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { resolveUser } from "#api/_lib/httpAuth.js";

const guard = publicRoute({
  unhandledMessage: "팝업을 불러오지 못했습니다.",
  logLabel: "site/popups",
  // 응답이 역할마다 달라 공유 캐시에도 브라우저 캐시에도 남기지 않는다.
  headers: { "Cache-Control": "private, no-store" },
});

const COLUMNS =
  "id, title, url, image_url, mobile_image_url, open_new_window, start_date, end_date, sort_order, is_active";

/** 로그인한 회원의 유형. 비로그인과 못 믿는 토큰은 null 이다. */
async function viewerRole(
  req: Parameters<typeof resolveUser>[0],
  db: SupabaseClient,
) {
  const user = await resolveUser(req);
  if (!user) return null;
  const { data, error } = await db
    .from("profiles")
    .select("member_type")
    .eq("id", user.userId)
    .maybeSingle();
  if (error) throw error;
  return data?.member_type ?? null;
}

export const popups = publicFactory
  .createApp()
  .get("/", guard, validate("query", popupsQuery), async (c) => {
    const { today, site } = c.req.valid("query");
    const db = c.var.supabaseAdmin();
    const role = await viewerRole({ headers: nodeHeaders(c) }, db);
    const base = db
      .from("popups")
      .select(COLUMNS)
      .eq("is_active", true)
      .eq("target_site", site ? "프리미엄" : "본 사이트")
      .or(`start_date.is.null,start_date.lte.${today}`)
      .or(`end_date.is.null,end_date.gte.${today}`);
    const forViewer = role
      ? base.or(`target_role.is.null,target_role.eq.${role}`)
      : base.is("target_role", null);
    const { data, error } = await forViewer.order("sort_order", {
      ascending: true,
    });
    if (error) throw error;
    return c.json({ items: data ?? [] } satisfies z.output<
      typeof popupsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
