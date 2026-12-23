// GET /api/mypage/approved-parent-link?student_id=<uuid>
// Authorization: Bearer <access_token>
//
// 학생의 승인된 학부모 연결 한 건(결제 요청 자격 판정용). 계약은 packages/shared/mypage/approved-parent-link.ts 다.
// 예전 브라우저 코드(supabase.from("parent_child_links") select)와 같은 범위를 서버로 옮겼다.
//   - 호출자 토큰의 클라이언트(createSupabaseUserClient)로 불러 parent_child_links RLS("parent_child_links party read",
//     supabase/migrations/20261123153447_utc_drop_legacy_kst.sql)가 그대로 판정한다: 본인이 학부모이거나 학생인 행만 보인다.
//     남의 학생 id 를 넣어도 0행이라 link 는 null 이다. 읽기 전용이라 부수 효과가 없다.
//
//   200 { link }   400 VALIDATION_FAILED   401 UNAUTHENTICATED   500

import {
  approvedParentLinkQuery,
  type approvedParentLinkResponse,
} from "@winning/shared/mypage/approved-parent-link.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "학부모 연결을 불러오지 못했습니다.",
  logLabel: "mypage/approved-parent-link",
  headers: { "Cache-Control": "no-store" },
});

export const approvedParentLink = userFactory
  .createApp()
  .get("/", guard, validate("query", approvedParentLinkQuery), async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("parent_child_links")
      .select("id, parent_id")
      .eq("student_id", c.req.valid("query").student_id)
      .eq("status", "approved")
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return c.json({ link: data } satisfies z.output<
      typeof approvedParentLinkResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
