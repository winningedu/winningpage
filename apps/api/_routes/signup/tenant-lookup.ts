// POST /api/signup/tenant-lookup  { code }
//
// 스쿨멘토 가입 1단계: 소속코드로 기관을 찾는다. 계정이 없는 상태라 인증이 없고, 오답 횟수 제한(IP 당 1시간 10회,
// 초과 시 WC068)은 DB 함수가 센다. 위닝 배포에서는 404. 요청, 응답 계약은 packages/shared/signup/tenant-lookup.ts 다.
//
//   200 { tenantId, name, orgType }
//   400 CLIENT_IP_MISSING / VALIDATION_FAILED
//   404 NOT_FOUND(위닝 배포) / TENANT_NOT_FOUND
//   429 WC068

import {
  SIGNUP_ERROR,
  tenantLookupBody,
  type tenantLookupResponseSchema,
} from "@winning/shared/signup/tenant-lookup.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  assertSchoolmentorSite,
  requireClientIp,
} from "#api/_lib/signup/gate.js";
import { lookupSignupTenant } from "#api/_lib/signup/tenant.js";

const guard = publicRoute({
  unhandledMessage: "잠시 후 다시 시도해 주세요.",
  logLabel: "[signup/tenant-lookup]",
  headers: { "Cache-Control": "no-store" },
});

// 본문 검증보다 먼저 보는 사이트 게이트와 요청 IP 확인(옛 라우트와 같은 순서).
const gate = publicFactory.createMiddleware(async (c, next) => {
  assertSchoolmentorSite();
  requireClientIp(c);
  await next();
});

export const tenantLookup = publicFactory
  .createApp()
  .post("/", guard, gate, validate("json", tenantLookupBody), async (c) => {
    const { code } = c.req.valid("json");
    const result = await lookupSignupTenant(
      c.var.supabaseAdmin(),
      code,
      requireClientIp(c),
    );
    if (!result.ok) {
      if (result.reason === "rate_limited") {
        throw new ProblemError(
          429,
          "소속코드를 너무 많이 틀렸어요. 잠시 뒤 다시 시도해 주세요.",
          SIGNUP_ERROR.WC068,
        );
      }
      throw new ProblemError(
        404,
        "소속코드를 다시 확인해 주세요.",
        SIGNUP_ERROR.TENANT_NOT_FOUND,
      );
    }
    return c.json({
      tenantId: result.tenant.id,
      name: result.tenant.name,
      orgType: result.tenant.orgType,
    } satisfies z.output<typeof tenantLookupResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
