// GET /api/console/groups
//   그룹 목록(W11). { groups: [{ id, name, studentCount }] }. studentCount 는 올해 재학생 중 주 학급이나
//   추가 반(student_extra_classes) 이 그 그룹의 학급인 학생 수로, 한 학생은 그룹마다 한 번만 세며
//   fn_group_soft_delete 가 막는 기준과 같다. 주 학급은 한 그룹, 추가 반은 다른 그룹이어도 두 그룹에 각각 센다.
//   삭제된 그룹은 빼고 이름순이다.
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
import {
  loadTenant,
  readAll,
  readQuery,
} from "../../_lib/console/directory.js";
import { fetchAllRows } from "../../_lib/console/paging.js";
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
    const [groupRows, classes, enrollments, extraClasses] = await Promise.all([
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
      readAll<Pick<Tables<"student_enrollments">, "class_id" | "student_id">>(
        admin,
        "student_enrollments",
        "class_id, student_id",
        (q) =>
          q
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .eq("status", "active"),
      ),
      // 키가 (학생, 학년도, 학급)이라 id 열이 없어 readAll 의 기본 정렬을 쓰지 않고 두 열로 정렬한다.
      fetchAllRows<
        Pick<Tables<"student_extra_classes">, "class_id" | "student_id">
      >((from, to) =>
        readQuery<
          Pick<Tables<"student_extra_classes">, "class_id" | "student_id">
        >(admin, "student_extra_classes", "class_id, student_id")
          .eq("tenant_id", actor.tenantId)
          .eq("school_year", schoolYear)
          .order("student_id")
          .order("class_id")
          .range(from, to),
      ),
    ]);
    const groupOfClass = new Map(classes.map((cls) => [cls.id, cls.group_id]));
    const students = new Map<string, Set<string>>();
    const add = (classId: string | null, studentId: string) => {
      const groupId = classId ? groupOfClass.get(classId) : null;
      if (!groupId) return;
      const set = students.get(groupId) ?? new Set<string>();
      set.add(studentId);
      students.set(groupId, set);
    };
    for (const e of enrollments) add(e.class_id, e.student_id);
    const active = new Set(enrollments.map((e) => e.student_id));
    for (const x of extraClasses) {
      if (active.has(x.student_id)) add(x.class_id, x.student_id);
    }
    return c.json({
      groups: groupRows
        .filter((g) => g.deleted_at === null)
        .map((g) => ({
          id: g.id,
          name: g.name,
          studentCount: students.get(g.id)?.size ?? 0,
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
