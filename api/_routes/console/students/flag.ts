// POST /api/console/students/flag { studentId }, DELETE /api/console/students/flag?studentId=
//
// W6a 특이학생 지정과 해제(사 #147). 담임은 담당 학급 학생만, 학교 관리자와 본사 대행은 기관 전체다.
// 범위 밖과 다른 기관의 학생은 404 로 숨긴다. 기관과 학생당 지정은 한 행이라(기본 키 tenant_id, student_id) 두 번 지정해도 같은 성공이고,
// 해제도 이미 풀려 있으면 같은 성공이다. 변경마다 접근 로그를 남기고, 남기지 못하면 500 이다.

import type { Context } from "hono";
import type { z } from "zod";
import {
  flagBodySchema,
  flagQuerySchema,
  type flagResponseSchema,
} from "../../../../shared/console/students/flag.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { requireScopedEnrollment } from "../../../_lib/console/studentScope.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { type ConsoleEnv, consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  unhandledMessage: "특이학생 지정을 처리하지 못했습니다.",
  logLabel: "[console/students/flag]",
  headers: { "Cache-Control": "no-store" },
});

async function setFlag(
  c: Context<ConsoleEnv>,
  studentId: string,
  flagging: boolean,
) {
  const actor = c.var.consoleActor;
  const admin = c.var.supabaseAdmin;
  await requireScopedEnrollment(admin, actor, studentId, {
    includeExtra: true,
  });

  if (flagging) {
    // 이미 지정돼 있으면 행을 그대로 둔다. 중복 오류를 삼키지 않고 충돌 자체를 무시한다.
    const { error } = await admin.from("student_flags").upsert(
      {
        student_id: studentId,
        tenant_id: actor.tenantId,
        flagged_teacher_id: actor.teacherId,
      },
      { onConflict: "tenant_id,student_id", ignoreDuplicates: true },
    );
    if (error) throw new Error("student flag insert failed");
  } else {
    const { error } = await admin
      .from("student_flags")
      .delete()
      .eq("student_id", studentId)
      .eq("tenant_id", actor.tenantId);
    if (error) throw new Error("student flag delete failed");
  }

  await writeConsoleAuditLog(
    {
      supabaseAdmin: admin,
      userId: c.var.userId,
      user: c.var.user,
      console: actor,
    },
    {
      action: "update",
      resourceKey: "studentFlag",
      targetId: studentId,
      meta: { flagged: flagging },
    },
  );
  return c.json({ flagged: flagging } satisfies z.output<
    typeof flagResponseSchema
  >);
}

export const studentsFlag = consoleFactory
  .createApp()
  .post("/", guard, validate("json", flagBodySchema), (c) =>
    setFlag(c, c.req.valid("json").studentId, true),
  )
  .delete("/", guard, validate("query", flagQuerySchema), (c) =>
    setFlag(c, c.req.valid("query").studentId, false),
  )
  .all("/", methodNotAllowed("POST", "DELETE"));
