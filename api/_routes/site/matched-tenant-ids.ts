// GET /api/site/matched-tenant-ids?studentProfileId=...
// Authorization: Bearer <access_token>
//
// 로그인 사용자가 소속으로 확인받을 수 있는 tenant id 목록. 계약은 shared/site/matched-tenant-ids.ts.
// 호출자 토큰의 클라이언트(createSupabaseUserClient)로 rpc fn_matched_tenant_ids 를 불러, 함수가 auth.uid() 로 판정한다
// (정의: supabase/migrations/20261123153447_utc_drop_legacy_kst.sql, authenticated 만 실행). 본문이나 질의로 사용자 id 를 받지 않는다.
// 옛 브라우저 호출은 세션이 있을 때만 이 rpc 를 불렀고, 세션이 없으면 빈 목록으로 확정했다(그 분기는 브라우저 훅이 지킨다).

import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";
import {
  matchedTenantIdsQuery,
  type matchedTenantIdsResponse,
} from "#shared/site/matched-tenant-ids.js";

const guard = user({
  unhandledMessage: "소속 정보를 불러오지 못했습니다.",
  logLabel: "site/matched-tenant-ids",
  headers: { "Cache-Control": "no-store" },
});

export const matchedTenantIds = publicFactory
  .createApp()
  .get("/", guard, validate("query", matchedTenantIdsQuery), async (c) => {
    const { studentProfileId, narrow } = c.req.valid("query");
    if (narrow) {
      // 상품 노출용(PRD-04#6.4). 서버 구매 검사(fn_tenant_matches)와 같은 쌍으로 보는 사람 본인과
      // 승인된 연결이 있는 그 학생만 본다. 연결된 다른 상대의 소속은 넣지 않는다.
      const admin = c.var.supabaseAdmin;
      const userId = c.var.userId;
      let pair = [userId];
      if (studentProfileId) {
        const link = await admin
          .from("parent_child_links")
          .select("student_id")
          .eq("parent_id", userId)
          .eq("student_id", studentProfileId)
          .eq("status", "approved")
          .maybeSingle();
        if (link.error) throw link.error;
        if (link.data) pair = [userId, studentProfileId];
      }
      const profiles = await admin
        .from("profiles")
        .select("id, tenant_id")
        .in("id", pair);
      if (profiles.error) throw profiles.error;
      const ids = [
        ...new Set(
          profiles.data.flatMap((p) => (p.tenant_id ? [p.tenant_id] : [])),
        ),
      ];
      return c.json({ ids } satisfies z.output<
        typeof matchedTenantIdsResponse
      >);
    }
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_matched_tenant_ids",
      {
        ...(studentProfileId ? { p_student_profile_id: studentProfileId } : {}),
      },
    );
    if (error) throw error;
    return c.json({ ids: data ?? [] } satisfies z.output<
      typeof matchedTenantIdsResponse
    >);
  })
  .all("/", methodNotAllowed("GET"));
