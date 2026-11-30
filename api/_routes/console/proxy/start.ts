// POST /api/console/proxy/start  { tenantId, reason }
//
// 본사 관리자가 기관 콘솔을 대행하는 8시간 세션을 연다(설계 5.2절, D10).
// 권한: 로그인 + HQ 권한 teacherConsoleProxy edit (fn_admin_effective_permissions).
// 읽기 전용 사유는 view 권한으로도 연다(결정 116, Q10). fn_console_actor 와 같은 술어다.

import type { z } from "zod";
import { CONSOLE_ERROR } from "../../../../shared/console/contract.js";
import {
  proxyStartRequestSchema,
  type proxyStartResponseSchema,
} from "../../../../shared/console/proxy/start.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import {
  hasProxyEditPermission,
  hasProxyViewPermission,
  PROXY_RESOURCE_KEY,
} from "../../../_lib/console/proxy.js";
import { userFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { user } from "../../../_lib/hono/user.js";
import { validate } from "../../../_lib/hono/validate.js";
import { assertQaAdminMayWrite } from "../../../_lib/qaAccount.js";

const guard = user({
  unhandledMessage: "대행을 시작하지 못했습니다.",
  logLabel: "[console/proxy/start]",
  headers: { "Cache-Control": "no-store" },
});

export const proxyStart = userFactory
  .createApp()
  .post("/", guard, validate("json", proxyStartRequestSchema), async (c) => {
    // 사유에 따라 필요한 권한이 달라 본문을 먼저 읽는다.
    const body = c.req.valid("json");
    const { supabaseAdmin: admin, user: me } = c.var;
    const readOnly = body.reason === "read_only";
    const permitted = readOnly
      ? await hasProxyViewPermission(admin, me.id)
      : await hasProxyEditPermission(admin, me.id);
    if (!permitted) {
      throw new ProblemError(
        403,
        "대행 권한이 없습니다.",
        PROBLEM_CODE.FORBIDDEN,
      );
    }

    // 읽기 전용 대행 시작은 쓰기로 세지 않는다(결정 116, 11/16 대행 차단 사례).
    if (!readOnly) {
      await assertQaAdminMayWrite(admin, me.id);
    }

    const { data: sessionId, error: startError } = await admin.rpc(
      "fn_proxy_start",
      {
        p_admin: me.id,
        p_tenant: body.tenantId,
        p_reason: body.reason,
      },
    );
    if (startError?.code === "23503") {
      throw new ProblemError(
        404,
        "기관을 찾을 수 없습니다.",
        CONSOLE_ERROR.TENANT_NOT_FOUND,
      );
    }
    if (startError || typeof sessionId !== "string") {
      throw new Error("fn_proxy_start failed");
    }

    await writeConsoleAuditLog(
      {
        supabaseAdmin: admin,
        userId: me.id,
        user: me,
        console: {
          kind: "hq_proxy",
          tenantId: body.tenantId,
          teacherId: null,
          classIds: [],
          proxySessionId: sessionId,
          mustChangePassword: false,
          loginId: null,
          readOnly,
        },
      },
      {
        action: "proxy_start",
        resourceKey: PROXY_RESOURCE_KEY,
        reason: body.reason,
      },
    );

    return c.json({ sessionId } satisfies z.output<
      typeof proxyStartResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
