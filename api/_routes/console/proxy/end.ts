// POST /api/console/proxy/end
//
// 본사 관리자의 열린 대행 세션을 닫는다(설계 5.2절, D10).
// 권한: 로그인 + HQ 권한 teacherConsoleProxy view 이상(읽기 전용 대행은 view 로 열린다).

import type { z } from "zod";
import type { proxyEndResponseSchema } from "../../../../shared/console/proxy/end.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import {
  hasProxyViewPermission,
  PROXY_RESOURCE_KEY,
} from "../../../_lib/console/proxy.js";
import { userFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { user } from "../../../_lib/hono/user.js";

const guard = user({
  unhandledMessage: "대행을 종료하지 못했습니다.",
  logLabel: "[console/proxy/end]",
  headers: { "Cache-Control": "no-store" },
});

export const proxyEnd = userFactory
  .createApp()
  .post("/", guard, async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    if (!(await hasProxyViewPermission(db, me.id))) {
      throw new ProblemError(
        403,
        "대행 권한이 없습니다.",
        PROBLEM_CODE.FORBIDDEN,
      );
    }

    const { data: sessionId, error: endError } = await db.rpc("fn_proxy_end", {
      p_admin: me.id,
    });
    if (endError) throw new Error("fn_proxy_end failed");
    // 열린 세션이 없으면 이미 끝난 것이다. 다시 불러도 같은 결과로 응답한다.
    if (typeof sessionId !== "string") {
      return c.json({ ended: false } satisfies z.output<
        typeof proxyEndResponseSchema
      >);
    }

    const { data: session, error: sessionError } = await db
      .from("proxy_sessions")
      .select("tenant_id, reason")
      .eq("id", sessionId)
      .maybeSingle();
    if (sessionError || !session)
      throw new Error("proxy session lookup failed");

    await writeConsoleAuditLog(
      {
        supabaseAdmin: db,
        userId: me.id,
        user: me,
        console: {
          kind: "hq_proxy",
          tenantId: session.tenant_id,
          teacherId: null,
          classIds: [],
          proxySessionId: sessionId,
          mustChangePassword: false,
          loginId: null,
          readOnly: session.reason === "read_only",
        },
      },
      { action: "proxy_end", resourceKey: PROXY_RESOURCE_KEY },
    );

    return c.json({ ended: true, sessionId } satisfies z.output<
      typeof proxyEndResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
