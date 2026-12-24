// POST /api/enrollment/join-tenant-lookup  { code }
//
// 기타 소속 학생이 옮길 기관을 소속코드로 확인한다(결정 96). 학생 id 는 토큰에서만 정한다. 계약은 packages/shared/enrollment/join-tenant-lookup.ts 다.
// 기타 소속이 아니면 DB 가 WC098, 오답이 1시간에 10번을 넘으면 WC068 을 낸다. 위닝 배포에서는 404.

import {
  joinTenantLookupBody,
  type joinTenantLookupResponse,
} from "@winning/shared/enrollment/join-tenant-lookup.js";
import type { z } from "zod";
import { enrollmentRpcProblem } from "#api/_lib/console/enrollmentErrors.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { siteConfigOrClosed } from "#api/_lib/site.js";

const guard = user({
  unhandledMessage: "소속코드를 확인하지 못했어요.",
  logLabel: "enrollment/join-tenant-lookup",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentJoinTenantLookup = userFactory
  .createApp()
  .post("/", guard, validate("json", joinTenantLookupBody), async (c) => {
    if (!siteConfigOrClosed().features.catchAllTenant) {
      throw new ProblemError(404, "찾을 수 없어요.", "NOT_FOUND");
    }
    const studentId = c.var.user.id;
    const { code } = c.req.valid("json");
    if (typeof code !== "string" || !code.trim()) {
      throw new ProblemError(400, "소속코드를 입력해 주세요.", "BAD_REQUEST");
    }

    const { data, error } = await c.var.supabaseAdmin.rpc(
      "fn_catch_all_tenant_lookup",
      { p_user: studentId, p_code: code.trim() },
    );
    if (error) {
      const problem = enrollmentRpcProblem(error);
      if (problem) throw problem;
      throw new Error("fn_catch_all_tenant_lookup failed");
    }
    const tenant = data?.[0];
    if (!tenant) {
      throw new ProblemError(
        404,
        "소속코드를 다시 확인해 주세요.",
        "TENANT_NOT_FOUND",
      );
    }
    return c.json({
      name: tenant.name,
      orgType: tenant.org_type,
    } satisfies z.output<typeof joinTenantLookupResponse>);
  })
  .all("/", methodNotAllowed("POST"));
