// POST /api/console/groups/delete  { groupId }
//
// 그룹 삭제(W11, soft delete). 학교 관리자와 본사 대행만.
// 올해 학급에 재학생이 있으면 fn_group_soft_delete 가 WC086 으로 막는다. 다른 기관의 그룹 id 는 404 로 숨긴다.
// 이미 삭제된 그룹을 다시 지워도 DB 가 그대로 돌려보내므로 멱등이다.

import type { z } from "zod";
import {
  deleteGroupRequestSchema,
  type deleteGroupResponseSchema,
} from "../../../../shared/console/groups/delete.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { enrollmentRpcProblem } from "../../../_lib/console/enrollmentErrors.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "그룹을 삭제하지 못했습니다.",
  logLabel: "[console/groups/delete]",
  headers: { "Cache-Control": "no-store" },
});

export const groupsDelete = consoleFactory
  .createApp()
  .post("/", guard, validate("json", deleteGroupRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { groupId } = c.req.valid("json");

    const { data: group, error: lookupError } = await admin
      .from("class_groups")
      .select("id, name")
      .eq("id", groupId)
      .eq("tenant_id", actor.tenantId)
      .maybeSingle();
    if (lookupError) throw new Error("class group lookup failed");
    if (!group) {
      throw new ProblemError(404, "그룹을 찾을 수 없어요.", "NOT_FOUND");
    }

    const { error } = await admin.rpc("fn_group_soft_delete", {
      p_group: groupId,
      p_actor: c.var.user.id,
      p_tenant: actor.tenantId,
    });
    if (error) {
      throw (
        enrollmentRpcProblem(error) ?? new Error("fn_group_soft_delete failed")
      );
    }

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "update",
        resourceKey: "classGroup",
        targetId: groupId,
        meta: { op: "delete", name: group.name },
      },
    );

    return c.json({} satisfies z.output<typeof deleteGroupResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
