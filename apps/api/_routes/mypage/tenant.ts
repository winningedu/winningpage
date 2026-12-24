// GET, POST /api/mypage/tenant
// Authorization: Bearer <access_token>
//
// 내 소속(기관). 계약은 packages/shared/mypage/tenant.ts 다. 둘 다 auth.uid() 로 본인을 정하는 SECURITY DEFINER 함수라
// service_role 이 아니라 호출자 토큰의 클라이언트로 불러 함수 자신의 판정(본인만, 1회 설정, 시도 횟수 제한, QA 보호)이 그대로 적용되게 한다.
//   GET  fn_my_tenant: 본인 소속의 이름만(tier 등 내부 칸은 함수가 주지 않는다). 소속이 없으면 tenant 가 null.
//   POST fn_set_my_tenant: 소속코드로 1회 설정한다. 이미 설정돼 있으면 WC071, 최근 1시간 실패 시도 초과는 WC068,
//        QA 계정이 QA 가 없는 기관으로 옮기면 WC103. 없는 코드는 raise 하지 않고 0행을 준다(raise 하면 시도 기록이 롤백돼 한도가 무력해진다).
//        시도 횟수는 DB 가 사용자 단위로 센다(IP 키 한도 아님).
//
//   GET  200 { tenant }   401   500
//   POST 200 { name}   400 VALIDATION_FAILED   401   403 QA_ACCOUNT_RESTRICTED   404 tenant_code_not_found
//        409 tenant_already_set   409 tenant_other_enrollment   429 too_many_tenant_attempts   500

import {
  type myTenantResponse,
  setTenantBody,
  type setTenantResponse,
  TENANT_ERROR,
} from "@winning/shared/mypage/tenant.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  ProblemError,
  qaBlocked,
} from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { QA_ACCOUNT_RESTRICTED_CODE } from "#api/_lib/qaAccount.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "소속을 처리하지 못했습니다.",
  logLabel: "mypage/tenant",
  headers: { "Cache-Control": "no-store" },
});

export const tenant = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_my_tenant",
    );
    if (error) throw error;
    const row = data[0];
    return c.json({
      tenant: row ? { name: row.name } : null,
    } satisfies z.output<typeof myTenantResponse>);
  })
  .post("/", guard, validate("json", setTenantBody), async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token).rpc(
      "fn_set_my_tenant",
      { p_code: c.req.valid("json").code },
    );
    if (error) {
      if (error.code === "WC071") {
        throw new ProblemError(
          409,
          "이미 소속이 설정되어 있어요.",
          TENANT_ERROR.ALREADY_SET,
        );
      }
      if (error.code === "WC100") {
        throw new ProblemError(
          409,
          "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.",
          TENANT_ERROR.OTHER_ENROLLMENT,
        );
      }
      if (error.code === "WC068") {
        throw new ProblemError(
          429,
          "시도 횟수를 초과했어요. 잠시 후 다시 시도해 주세요.",
          TENANT_ERROR.TOO_MANY_ATTEMPTS,
        );
      }
      // 프리미엄 기관은 지정으로만 들어간다. 쓸 수 없는 코드라 없는 코드와 같게 답한다.
      if (error.code === "WC197") {
        throw new ProblemError(
          404,
          "존재하지 않는 소속코드입니다. 소속코드를 다시 확인해 주세요.",
          TENANT_ERROR.CODE_NOT_FOUND,
        );
      }
      if (error.code === "WC103") throw qaBlocked(QA_ACCOUNT_RESTRICTED_CODE);
      throw error;
    }
    const row = data[0];
    if (!row) {
      throw new ProblemError(
        404,
        "존재하지 않는 소속코드입니다. 소속코드를 다시 확인해 주세요.",
        TENANT_ERROR.CODE_NOT_FOUND,
      );
    }
    return c.json({ name: row.name } satisfies z.output<
      typeof setTenantResponse
    >);
  })
  .all("/", methodNotAllowed("GET", "POST"));
