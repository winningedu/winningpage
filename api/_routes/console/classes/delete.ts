// POST /api/console/classes/delete  { classId }
//
// 빈 반 삭제(QA 51). 학교 관리자와 본사 대행만. 등록 학생, 대기 명단, 담당 선생님이 하나라도 있으면 409.
// 검사와 삭제는 fn_class_delete 한 번으로 끝나 그 사이에 학생이 들어와도 비어 있지 않은 반은 지워지지 않는다.
// 이미 지워졌거나 다른 기관의 반이면 404 라서, 성공한 요청을 다시 보내면 404 를 받는다. 접근 로그는 삭제 뒤에 쓴다(결정 18).

import type { z } from "zod";
import {
  deleteRequestSchema,
  type deleteResponseSchema,
} from "../../../../shared/console/classes/delete.js";
import type { Tables } from "../../../../src/types/database.types.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "반을 삭제하지 못했습니다.",
  logLabel: "[console/classes/delete]",
  headers: { "Cache-Control": "no-store" },
});

export const classesDelete = consoleFactory
  .createApp()
  .post("/", guard, validate("json", deleteRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { classId } = c.req.valid("json");

    const { data, error } = await admin.rpc("fn_class_delete", {
      p_class_id: classId,
      p_tenant: actor.tenantId,
    });
    if (error) throw new Error("class delete failed");
    const deletedRows: Pick<Tables<"classes">, "id" | "grade" | "name">[] =
      data ?? [];
    const deleted = deletedRows[0];

    if (!deleted) {
      const { data: found, error: readError } = await admin
        .from("classes")
        .select("id")
        .eq("id", classId)
        .eq("tenant_id", actor.tenantId)
        .maybeSingle();
      if (readError) throw new Error("class read failed");
      if (found) {
        throw new ProblemError(
          409,
          "학생이나 담당 선생님이 있는 반은 삭제할 수 없어요.",
          "CLASS_NOT_EMPTY",
        );
      }
      throw new ProblemError(
        404,
        "이미 삭제되었거나 없는 반이에요.",
        "CLASS_NOT_FOUND",
      );
    }

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "update",
        resourceKey: "classDelete",
        targetId: deleted.id,
        rowCount: 1,
        meta: { classId: deleted.id, grade: deleted.grade, name: deleted.name },
      },
    );
    return c.json({} satisfies z.output<typeof deleteResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
