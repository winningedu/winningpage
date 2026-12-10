// POST /api/console/students/extra-classes  { studentId, classId }
//
// 학생에게 추가 반 하나를 더한다(QA 65). 학교 관리자와 본사 대행만. 읽기 전용 대행은 공통 가드가 403 으로 막는다.
// 검사와 쓰기는 fn_extra_class_add 한 번으로 끝난다. 이미 있으면 200 { changed: false } 이고 접근 로그는 실제로 더했을 때만 쓴다.

import type { z } from "zod";
import {
  extraClassRequestSchema,
  type extraClassResponseSchema,
} from "../../../../shared/console/students/extra-classes.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { enrollmentRpcProblem } from "../../../_lib/console/enrollmentErrors.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "추가 반을 정하지 못했습니다.",
  logLabel: "[console/students/extra-classes]",
  headers: { "Cache-Control": "no-store" },
});

export const studentsExtraClasses = consoleFactory
  .createApp()
  .post("/", guard, validate("json", extraClassRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const { studentId, classId } = c.req.valid("json");

    const { data, error } = await c.var.supabaseAdmin.rpc(
      "fn_extra_class_add",
      {
        p_student: studentId,
        p_class: classId,
        p_actor: c.var.userId,
        p_tenant: actor.tenantId,
      },
    );
    if (error) {
      const problem = enrollmentRpcProblem(error);
      if (problem) throw problem;
      throw new Error("fn_extra_class_add failed");
    }
    const changed = data === true;

    if (changed) {
      await writeConsoleAuditLog(
        { ...c.var, console: actor },
        {
          action: "update",
          resourceKey: "studentExtraClass",
          targetId: studentId,
          rowCount: 1,
          meta: { studentId, classId, op: "add" },
        },
      );
    }
    return c.json({ changed } satisfies z.output<
      typeof extraClassResponseSchema
    >);
  })
  .all("/", methodNotAllowed("POST"));
