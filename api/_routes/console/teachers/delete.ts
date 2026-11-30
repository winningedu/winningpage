// POST /api/console/teachers/delete  { teacherIds: string[] }
//
// 선생님 삭제, 한 명 또는 여러 명(교 #118, #211). 담당 학급을 모두 지우고 soft delete 한다.
// 로그인 아이디는 다시 쓰이지 않는다. 응답에 담당 학급의 재학생 수를 싣는다(W14d 안내).
// DB 를 먼저 커밋하고 Auth 사용자 삭제는 그 뒤에 한다. 실패하면 같은 요청을 다시 보내 마무리한다.
// 본인 계정이 하나라도 끼면 DB 가 WC108 로 거절하고, 409 SELF_CHANGE 로 요청 전체가 실패한다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import {
  deleteRequestSchema,
  type deleteResponseSchema,
} from "../../../../shared/console/teachers/delete.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { outOfScope } from "../../../_lib/console/scope.js";
import {
  RpcError,
  TEACHERS_RESOURCE_KEY,
} from "../../../_lib/console/teacherAccounts.js";
import {
  deleteAuthUser,
  loadTeachersInScope,
  teacherProblem,
} from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

interface SoftDeletedTeacher {
  teacher_id: string;
  profile_id: string | null;
  active_students: number | string;
}

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "선생님을 삭제하지 못했습니다.",
  logLabel: "[console/teachers/delete]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersDelete = consoleFactory
  .createApp()
  .post("/", guard, validate("json", deleteRequestSchema), async (c) => {
    const ids = [...new Set(c.req.valid("json").teacherIds)];
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;

    // 삭제된 교사도 허용한다: Auth 삭제가 끊긴 뒤 같은 요청을 다시 보내는 재시도 경로다.
    const scoped = await loadTeachersInScope(admin, actor.tenantId, ids, {
      allowDeleted: true,
    });
    if (!scoped) throw outOfScope();

    try {
      const { data, error } = await admin.rpc("fn_teacher_soft_delete", {
        p_teacher_ids: ids,
        p_actor: c.var.userId,
        p_tenant: actor.tenantId,
      });
      if (error) throw new RpcError("fn_teacher_soft_delete", error.code);
      const rows: SoftDeletedTeacher[] = data ?? [];
      const activeStudents = rows.reduce(
        (sum, row) => sum + Number(row.active_students),
        0,
      );

      await writeConsoleAuditLog(
        {
          supabaseAdmin: admin,
          userId: c.var.userId,
          user: c.var.user,
          console: actor,
        },
        {
          action: "account_delete",
          resourceKey: TEACHERS_RESOURCE_KEY,
          rowCount: rows.length,
          meta: { teacherIds: ids, activeStudents },
        },
      );

      for (const row of rows) {
        if (row.profile_id) await deleteAuthUser(admin, row.profile_id);
      }
      return c.json({
        deleted: rows.length,
        activeStudents,
      } satisfies z.output<typeof deleteResponseSchema>);
    } catch (error) {
      throw teacherProblem(error) ?? error;
    }
  })
  .all("/", methodNotAllowed("POST"));
