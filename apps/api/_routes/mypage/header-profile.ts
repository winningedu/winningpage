// GET /api/mypage/header-profile
// Authorization: Bearer <access_token>
//
// 헤더 이름 칩용 프로필. 계약은 packages/shared/mypage/header-profile.ts 다.
//   토큰 사용자의 id 행 하나만 읽는다. 이메일이나 사용자명(이메일의 @ 앞)으로 다른 행을 찾지 않는다:
//   관리자는 profiles RLS 로 남의 행도 읽을 수 있어, 그렇게 찾으면 다른 사람 이름이 헤더에 뜬다. 행이 없으면 profile 은 null 이다.
//   호출자 토큰의 클라이언트(createSupabaseUserClient)로 불러 profiles RLS 가 그대로 판정한다.
//
//   200 { profile }   401 UNAUTHENTICATED

import type { headerProfileResponse } from "@winning/shared/mypage/header-profile.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "프로필을 불러오지 못했습니다.",
  logLabel: "mypage/header-profile",
  headers: { "Cache-Control": "no-store" },
});

const PROFILE_COLUMNS = "id, name, email, username, member_type, role";

export const headerProfile = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", c.var.user.id)
      .maybeSingle();
    if (error) throw error;
    return c.json({
      profile: data,
    } satisfies z.output<typeof headerProfileResponse>);
  })
  .all("/", methodNotAllowed("GET"));
