// GET /api/console/groups
//   그룹 목록(W11). { groups: [{ id, name, studentCount }] }. studentCount 는 올해 학급의 재학생 수로
//   fn_group_soft_delete 가 막는 기준과 같다. 삭제된 그룹은 빼고 이름순이다.
// POST /api/console/groups  { name }
//
// 그룹 만들기(W11). 학교 관리자와 본사 대행만, 기관은 행위자에서 정한다.
// 같은 이름(대소문자 무시, 삭제된 그룹 제외)은 유일 인덱스가 막아 409 로 답한다.

import type { z } from "zod";
import {
  createGroupRequestSchema,
  type createGroupResponseSchema,
  type groupsResponseSchema,
} from "../../../shared/console/groups.js";
import type { Tables } from "../../../src/types/database.types.js";
import { writeConsoleAuditLog } from "../../_lib/console/audit.js";
import { loadTenant, readAll } from "../../_lib/console/directory.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "그룹 요청을 처리하지 못했습니다.",
  logLabel: "[console/groups]",
  headers: { "Cache-Control": "no-store" },
});

export const groups = consoleFactory
  .createApp()
  .get("/", guard, async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { schoolYear } = await loadTenant(admin, actor.tenantId);
    const [groupRows, classes, enrollments] = await Promise.all([
      readAll<Pick<Tables<"class_groups">, "id" | "name" | "deleted_at">>(
        admin,
        "class_groups",
        "id, name, deleted_at",
        (q) => q.eq("tenant_id", actor.tenantId),
      ),
      readAll<Pick<Tables<"classes">, "id" | "group_id">>(
        admin,
        "classes",
        "id, group_id",
        (q) => q.eq("tenant_id", actor.tenantId).eq("school_year", schoolYear),
      ),
      readAll<Pick<Tables<"student_enrollments">, "class_id">>(
        admin,
        "student_enrollments",
        "class_id",
        (q) =>
          q
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .eq("status", "active"),
      ),
    ]);
    const groupOfClass = new Map(classes.map((cls) => [cls.id, cls.group_id]));
    const counts = new Map<string, number>();
    for (const e of enrollments) {
      const groupId = e.class_id ? groupOfClass.get(e.class_id) : null;
      if (groupId) counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
    }
    return c.json({
      groups: groupRows
        .filter((g) => g.deleted_at === null)
        .map((g) => ({
          id: g.id,
          name: g.name,
          studentCount: counts.get(g.id) ?? 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ko")),
    } satisfies z.output<typeof groupsResponseSchema>);
  })
  .post("/", guard, validate("json", createGroupRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const { name } = c.req.valid("json");

    const { data: group, error } = await c.var.supabaseAdmin
      .from("class_groups")
      .insert({ tenant_id: actor.tenantId, name })
      .select("id")
      .single();
    if (error?.code === "23505") {
      throw new ProblemError(409, "이미 있는 그룹 이름이에요.", "GROUP_EXISTS");
    }
    if (error || !group) throw new Error("class group insert failed");

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "update",
        resourceKey: "classGroup",
        targetId: group.id,
        meta: { op: "create", name },
      },
    );

    return c.json({ groupId: group.id } satisfies z.output<
      typeof createGroupResponseSchema
    >);
  })
  .all("/", methodNotAllowed("GET", "POST"));
