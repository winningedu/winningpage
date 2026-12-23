// GET /api/mypage/children
// Authorization: Bearer <access_token>
//
// 학부모의 자녀 목록(연결 상태, 학교, 이용 중인 서비스 요약). 계약은 packages/shared/mypage/children.ts 다.
// fn_parent_children 은 auth.uid() 로 본인을 정하는 SECURITY DEFINER 함수라 service_role 이 아니라 호출자 토큰의 클라이언트로 불러
// 함수 자신의 범위(본인이 학부모인 pending, approved 연결의 자녀)가 그대로 적용되게 한다.
// 학부모 화면 셋(자녀 목록, 성장 리포트, 학습진단 리포트)이 "이 학생이 내 승인된 자녀인가" 판정에 같은 응답을 쓴다.
//
//   200 { items }   401 UNAUTHENTICATED   500

import {
  type childrenResponse,
  childServices,
} from "@winning/shared/mypage/children.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "자녀 목록을 불러오지 못했습니다.",
  logLabel: "mypage/children",
  headers: { "Cache-Control": "no-store" },
});

export const children = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_parent_children",
    );
    if (error) throw error;
    return c.json({
      items: data.map((row) => ({
        link_id: row.link_id,
        student_profile_id: row.student_profile_id,
        link_status: row.link_status,
        linked_at: row.linked_at,
        student_name: row.student_name,
        school_type: row.school_type,
        school_name: row.school_name,
        // jsonb 라 계약 스키마로 좁힌다. 모양이 다르면 500 이다(화면이 잘못된 서비스 행을 그리지 않게).
        services: childServices.parse(row.services),
      })),
    } satisfies z.output<typeof childrenResponse>);
  })
  .all("/", methodNotAllowed("GET"));
