// GET /api/site/matched-tenant-ids?studentProfileId=...
// Authorization: Bearer <access_token>
//
// 로그인 사용자가 소속으로 확인받을 수 있는 tenant id 목록. 계약은 packages/shared/site/matched-tenant-ids.ts.
// 호출자 토큰의 클라이언트(createSupabaseUserClient)로 rpc fn_matched_tenant_ids 를 불러, 함수가 auth.uid() 로 판정한다
// (정의: supabase/migrations/20261123153447_utc_drop_legacy_kst.sql, authenticated 만 실행). 본문이나 질의로 사용자 id 를 받지 않는다.
// 옛 브라우저 호출은 세션이 있을 때만 이 rpc 를 불렀고, 세션이 없으면 빈 목록으로 확정했다(그 분기는 브라우저 훅이 지킨다).

import {
  matchedTenantIdsQuery,
  type matchedTenantIdsResponse,
} from "@winning/shared/site/matched-tenant-ids.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "소속 정보를 불러오지 못했습니다.",
  logLabel: "site/matched-tenant-ids",
  headers: { "Cache-Control": "no-store" },
});

export const matchedTenantIds = publicFactory
  .createApp()
  .get("/", guard, validate("query", matchedTenantIdsQuery), async (c) => {
    const { studentProfileId } = c.req.valid("query");
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_matched_tenant_ids",
      {
        ...(studentProfileId ? { p_student_profile_id: studentProfileId } : {}),
      },
    );
    if (error) throw error;
    const ids: string[] = data ?? [];
    // 일반 고객 판정은 fn_hq_is_b2c_tenant 와 같다. 읽지 못하면 일반 고객으로 보지 않고 실패한다.
    let catchAllCount = 0;
    if (ids.length > 0) {
      const tenants = await c.var.supabaseAdmin
        .from("tenants")
        .select("is_catch_all")
        .in("id", ids);
      if (tenants.error) throw tenants.error;
      catchAllCount = tenants.data.filter((t) => t.is_catch_all).length;
    }
    return c.json({
      ids,
      isGeneralCustomer: catchAllCount === ids.length,
    } satisfies z.output<typeof matchedTenantIdsResponse>);
  })
  .all("/", methodNotAllowed("GET"));
