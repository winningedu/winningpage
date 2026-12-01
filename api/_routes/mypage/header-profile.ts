// GET /api/mypage/header-profile
// Authorization: Bearer <access_token>
//
// 헤더 이름 칩용 프로필. 계약은 shared/mypage/header-profile.ts 다. 예전 브라우저 코드(supabase.from("profiles") select 셋)와 같은 순서를 서버로 옮겼다.
//   id 로 읽고 이름이 있으면 끝, 없으면 이메일(공백 제거, 소문자), 사용자명(이메일의 @ 앞) 순으로 이름이 있는 행을 찾는다.
//   이름이 있는 행이 없으면 id, 이메일, 사용자명 순서로 처음 찾은 행을 준다. 한 단계의 읽기 오류는 로그만 남기고 다음 단계로 간다.
//   호출자 토큰의 클라이언트(createSupabaseUserClient)로 불러 profiles RLS 가 그대로 판정한다.
//
//   200 { profile }   401 UNAUTHENTICATED

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import type { headerProfileResponse } from "../../../shared/mypage/header-profile.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "프로필을 불러오지 못했습니다.",
  logLabel: "mypage/header-profile",
  headers: { "Cache-Control": "no-store" },
});

const PROFILE_COLUMNS = "id, name, email, username, member_type, role";

type HeaderProfile = NonNullable<
  z.output<typeof headerProfileResponse>["profile"]
>;

async function readProfile(
  client: SupabaseClient,
  column: "id" | "email" | "username",
  value: string,
): Promise<HeaderProfile | null> {
  if (!value) return null;
  const { data, error } = await client
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq(column, value)
    .maybeSingle();
  if (error) {
    console.error(`mypage/header-profile ${column} 조회 실패:`, error);
    return null;
  }
  return data;
}

export const headerProfile = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const client = createSupabaseUserClient(c.var.token);
    const email = (c.var.user.email ?? "").trim();

    const byId = await readProfile(client, "id", c.var.user.id);
    if (byId?.name) return c.json({ profile: byId });

    const byEmail = await readProfile(client, "email", email.toLowerCase());
    if (byEmail?.name) return c.json({ profile: byEmail });

    const byUsername = await readProfile(
      client,
      "username",
      email.split("@")[0] ?? "",
    );
    if (byUsername?.name) return c.json({ profile: byUsername });

    return c.json({
      profile: byId ?? byEmail ?? byUsername,
    } satisfies z.output<typeof headerProfileResponse>);
  })
  .all("/", methodNotAllowed("GET"));
