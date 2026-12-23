// GET /api/mypage/service-grants
// Authorization: Bearer <access_token>
//
// 나의 서비스 탭이 카드를 만드는 두 원장: 본인의 살아있는(revoked_at 없는) 이용 부여 program_access_grants 와, 회차 소비 performance_credit_ledger.
// 계약은 packages/shared/mypage/service-grants.ts 다. 두 조회는 옛 브라우저 조회(MyServicesTab)와 같다.
// 호출자 토큰의 클라이언트로 읽어 두 테이블의 본인 RLS(profile_id = auth.uid())가 그대로 적용된다. 소비 합산은 화면이 grant 별로 한다.
//
//   200 { grants, ledger }   401 UNAUTHENTICATED   500

import type { myServiceGrantsResponse } from "@winning/shared/mypage/service-grants.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

type ServiceGrantsBody = z.output<typeof myServiceGrantsResponse>;

const guard = user({
  unhandledMessage: "이용 중인 서비스를 불러오지 못했습니다.",
  logLabel: "mypage/service-grants",
  headers: { "Cache-Control": "no-store" },
});

export const serviceGrants = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const client = createSupabaseUserClient(c.var.token);
    const me = c.var.user.id;
    const [grants, ledger] = await Promise.all([
      client
        .from("program_access_grants")
        .select(
          "id, program_key, granted_sessions, granted_months, starts_at, expires_at, first_accessed_at",
        )
        .eq("profile_id", me)
        .is("revoked_at", null)
        .overrideTypes<ServiceGrantsBody["grants"], { merge: false }>(),
      client
        .from("performance_credit_ledger")
        .select("grant_id, delta")
        .eq("profile_id", me)
        .overrideTypes<ServiceGrantsBody["ledger"], { merge: false }>(),
    ]);
    if (grants.error) throw grants.error;
    if (ledger.error) throw ledger.error;
    return c.json({
      grants: grants.data,
      ledger: ledger.data,
    } satisfies ServiceGrantsBody);
  })
  .all("/", methodNotAllowed("GET"));
