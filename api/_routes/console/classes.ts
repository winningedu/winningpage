// GET /api/console/classes?year=
//
// 학급 목록(W13 필터, W13b 선택지, 담임 없는 반 안내). year 가 없으면 기관의 현재 학년도.
// 담임은 담당 학급만, 학교 관리자와 본사 대행은 기관 전체를 본다. 이름이 없는 목록이라 가리지 않는다.

import type { z } from "zod";
import {
  classesQuerySchema,
  type classesResponseSchema,
} from "../../../shared/console/classes.js";
import type { Tables } from "../../../src/types/database.types.js";
import {
  compareClassName,
  gradeRank,
  loadGroupNames,
  loadHomeroomClassIds,
  loadTenant,
  readAll,
} from "../../_lib/console/directory.js";
import { scopeQuery } from "../../_lib/console/scope.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = consoleAuth({
  unhandledMessage: "반 목록을 불러오지 못했습니다.",
  logLabel: "[console/classes]",
  headers: { "Cache-Control": "no-store" },
});

export const classes = consoleFactory
  .createApp()
  .get("/", guard, validate("query", classesQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;

    const { year: rawYear } = c.req.valid("query");
    const year = rawYear
      ? Number(rawYear)
      : (await loadTenant(admin, actor.tenantId)).schoolYear;

    const [rows, groupNames, homerooms] = await Promise.all([
      readAll<Pick<Tables<"classes">, "id" | "grade" | "group_id" | "name">>(
        admin,
        "classes",
        "id, grade, group_id, name",
        (q) =>
          scopeQuery(q, actor, { classColumn: "id" }).eq("school_year", year),
      ),
      loadGroupNames(admin, actor.tenantId),
      loadHomeroomClassIds(admin, actor.tenantId),
    ]);

    const items = rows.map((r) => ({
      id: r.id,
      grade: r.grade,
      groupId: r.group_id,
      groupName: r.group_id ? (groupNames.get(r.group_id) ?? null) : null,
      name: r.name,
      hasHomeroom: homerooms.has(r.id),
    }));
    items.sort(
      (a, b) =>
        gradeRank(a.grade) - gradeRank(b.grade) ||
        (a.groupName ?? "").localeCompare(b.groupName ?? "", "ko") ||
        compareClassName(a.name, b.name),
    );

    return c.json({ classes: items } satisfies z.output<
      typeof classesResponseSchema
    >);
  })
  .all("/", methodNotAllowed("GET"));
