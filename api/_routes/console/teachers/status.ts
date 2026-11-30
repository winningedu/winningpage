// POST /api/console/teachers/status  { teacherId, status: "active" | "inactive" }
//
// 선생님 활성화, 비활성화(교 #128, #150). 본인은 바꿀 수 없고 마지막 학교 관리자는 DB 가 막는다.
// DB 를 먼저 커밋하면 콘솔 판정이 곧바로 막히고, Auth 정지는 그 뒤에 한다(실패하면 같은 요청을 다시 보낸다).
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import {
  statusRequestSchema,
  type statusResponseSchema,
} from "../../../../shared/console/teachers/status.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { outOfScope } from "../../../_lib/console/scope.js";
import {
  RpcError,
  TEACHERS_RESOURCE_KEY,
} from "../../../_lib/console/teacherAccounts.js";
import {
  loadTeachersInScope,
  setAuthBan,
  teacherProblem,
} from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "상태를 바꾸지 못했습니다.",
  logLabel: "[console/teachers/status]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersStatus = consoleFactory
  .createApp()
  .post("/", guard, validate("json", statusRequestSchema), async (c) => {
    const { teacherId, status } = c.req.valid("json");
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;

    const scoped = await loadTeachersInScope(admin, actor.tenantId, [
      teacherId,
    ]);
    if (!scoped) throw outOfScope();

    try {
      const { data: profileId, error } = await admin.rpc(
        "fn_teacher_set_status",
        {
          p_teacher_id: teacherId,
          p_status: status,
          p_actor: c.var.userId,
          p_tenant: actor.tenantId,
        },
      );
      if (error) throw new RpcError("fn_teacher_set_status", error.code);

      await writeConsoleAuditLog(
        {
          supabaseAdmin: admin,
          userId: c.var.userId,
          user: c.var.user,
          console: actor,
        },
        {
          action: "account_status",
          resourceKey: TEACHERS_RESOURCE_KEY,
          targetId: teacherId,
          meta: { status },
        },
      );

      if (typeof profileId === "string") {
        await setAuthBan(admin, profileId, status);
      }
    } catch (error) {
      throw teacherProblem(error) ?? error;
    }
    return c.json({} satisfies z.output<typeof statusResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
