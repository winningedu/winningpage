// PATCH /api/console/teachers/name  { teacherId, name }
//
// 선생님 이름 수정(교 #117). 이름만 바꾸고 로그인 아이디, 전화번호, 기관은 그대로다.
// 계정이 있으면 프로필 이름도 맞춘다(화면 표시용 사본이라 같은 트랜잭션이 아니어도 된다).
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import {
  nameRequestSchema,
  type nameResponseSchema,
} from "../../../../shared/console/teachers/name.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { outOfScope } from "../../../_lib/console/scope.js";
import {
  RpcError,
  TEACHERS_RESOURCE_KEY,
} from "../../../_lib/console/teacherAccounts.js";
import { loadTeachersInScope } from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "이름을 바꾸지 못했습니다.",
  logLabel: "[console/teachers/name]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersName = consoleFactory
  .createApp()
  .patch("/", guard, validate("json", nameRequestSchema), async (c) => {
    const { teacherId, name } = c.req.valid("json");
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;

    const scoped = await loadTeachersInScope(admin, actor.tenantId, [
      teacherId,
    ]);
    const teacher = scoped?.[0];
    if (!teacher) throw outOfScope();

    const { error } = await admin
      .from("teachers")
      .update({ name })
      .eq("id", teacherId)
      .eq("tenant_id", actor.tenantId);
    if (error) throw new RpcError("teachers name update", error.code);

    if (teacher.profileId) {
      const { error: profileError } = await admin
        .from("profiles")
        .update({ name })
        .eq("id", teacher.profileId);
      if (profileError)
        throw new RpcError("profiles name update", profileError.code);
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
        resourceKey: TEACHERS_RESOURCE_KEY,
        targetId: teacherId,
        meta: { field: "name" },
      },
    );
    return c.json({} satisfies z.output<typeof nameResponseSchema>);
  })
  .all("/", methodNotAllowed("PATCH"));
