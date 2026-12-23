// GET /api/mypage/student-parent
// Authorization: Bearer <access_token>
//
// 학생이 연결된 학부모(pending, approved)를 읽는다. 계약은 packages/shared/mypage/student-parent.ts 다.
// fn_student_parent 는 auth.uid() 로 본인을 정하는 SECURITY DEFINER 함수라 service_role 이 아니라 호출자 토큰의 클라이언트로 불러
// 함수 자신의 범위(본인이 학생인 연결)가 그대로 적용되게 한다. 화면이 쓰는 칸(연결 id, 상태, 시각, 학부모 이름)만 싣는다.
//
//   200 { items }   401 UNAUTHENTICATED   500

import type { studentParentResponse } from "@winning/shared/mypage/student-parent.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "학부모 연결을 불러오지 못했습니다.",
  logLabel: "mypage/student-parent",
  headers: { "Cache-Control": "no-store" },
});

export const studentParent = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_student_parent",
    );
    if (error) throw error;
    return c.json({
      items: data.map((row) => ({
        link_id: row.link_id,
        link_status: row.link_status,
        linked_at: row.linked_at,
        parent_name: row.parent_name,
      })),
    } satisfies z.output<typeof studentParentResponse>);
  })
  .all("/", methodNotAllowed("GET"));
