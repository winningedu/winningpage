// POST /api/console/teachers/assignments
//   { teacherId, add?: [{ grade, name, groupId? }], removeClassIds?: string[], primaryClassId?: string }
//
// 담당 학급 변경(W16a, 교 #232). 한 트랜잭션에서 더하고, 지우고, 주담당을 정한다.
// 담임의 마지막 학급 제거는 막고, 다른 교사가 이미 담임인 학급은 409 다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import {
  assignmentsRequestSchema,
  type assignmentsResponseSchema,
} from "../../../../shared/console/teachers/assignments.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { outOfScope } from "../../../_lib/console/scope.js";
import {
  hasMixedClassForSchool,
  parseClassRows,
  RpcError,
} from "../../../_lib/console/teacherAccounts.js";
import {
  badRequest,
  loadTeachersInScope,
  teacherProblem,
} from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const ASSIGNMENTS_RESOURCE_KEY = "console.teacher_assignments";
const INVALID_MESSAGE = "대상과 반을 확인해 주세요.";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "담당 반을 바꾸지 못했습니다.",
  logLabel: "[console/teachers/assignments]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersAssignments = consoleFactory
  .createApp()
  .post("/", guard, validate("json", assignmentsRequestSchema), async (c) => {
    const body = c.req.valid("json");
    const add = parseClassRows(body.add);
    if (!add) throw badRequest(INVALID_MESSAGE);
    const removeClassIds = body.removeClassIds ?? [];
    const primary = body.primaryClassId ?? null;
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    if (await hasMixedClassForSchool(admin, actor.tenantId, add)) {
      throw badRequest(INVALID_MESSAGE);
    }

    const scoped = await loadTeachersInScope(admin, actor.tenantId, [
      body.teacherId,
    ]);
    if (!scoped) throw outOfScope();

    try {
      const { error } = await admin.rpc("fn_assignment_set", {
        p_teacher_id: body.teacherId,
        p_add: add,
        p_remove_class_ids: removeClassIds,
        p_primary: primary,
        p_tenant: actor.tenantId,
      });
      if (error) throw new RpcError("fn_assignment_set", error.code);

      await writeConsoleAuditLog(
        {
          supabaseAdmin: admin,
          userId: c.var.userId,
          user: c.var.user,
          console: actor,
        },
        {
          action: "update",
          resourceKey: ASSIGNMENTS_RESOURCE_KEY,
          targetId: body.teacherId,
          meta: {
            added: add.length,
            removed: removeClassIds.length,
            primaryClassId: primary,
          },
        },
      );
      return c.json({} satisfies z.output<typeof assignmentsResponseSchema>);
    } catch (error) {
      throw teacherProblem(error) ?? error;
    }
  })
  .all("/", methodNotAllowed("POST"));
