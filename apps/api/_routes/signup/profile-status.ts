// GET /api/signup/profile-status
// Authorization: Bearer <access_token>
//
// 이메일 인증을 마친 본인 계정이 이미 가입을 끝냈는지 본다. 옛 브라우저 읽기는 profiles_select_own 정책
// (본인 행만)이 걸렸으므로 토큰 사용자의 행 하나만, 읽던 두 열만 돌려준다. 계약은 packages/shared/signup/profile-status.ts 다.
//
//   200 { email, memberType }  (행이 없으면 둘 다 null)
//   401 UNAUTHENTICATED

import type { profileStatusResponseSchema } from "@winning/shared/signup/profile-status.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";

const guard = user({
  unhandledMessage: "가입 정보를 확인하지 못했어요.",
  logLabel: "[signup/profile-status]",
  headers: { "Cache-Control": "no-store" },
});

export const profileStatus = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const { data, error } = await db
      .from("profiles")
      .select("email, member_type")
      .eq("id", me.id)
      .maybeSingle();
    if (error) throw new Error(error.message, { cause: error });
    return c.json({
      email: data?.email ?? null,
      memberType: data?.member_type ?? null,
    } satisfies z.output<typeof profileStatusResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
