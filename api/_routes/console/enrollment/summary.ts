// GET /api/console/enrollment/summary
//
// W7 이용현황. 학교 관리자와 본사 대행만. 현재 학년도 학급마다 재학생 총원, 정원(없으면 null),
// 서비스를 하나라도 쓴 학생 수(joined)와 서비스별 이용 인원을 준다. 학생 이름은 담지 않는다(집계만, 교 #40).
// 학년, 반 조회는 화면이 이 행들을 거른다(요약 합계도 행에서 낸다).

import type { z } from "zod";
import type { summaryResponseSchema } from "../../../../shared/console/enrollment/summary.js";
import { allInOrder } from "../../../../src/lib/concurrency/allInOrder.js";
import { startEarly } from "../../../../src/lib/concurrency/startEarly.js";
import { ymdIn } from "../../../../src/lib/time/day.js";
import type { Tables } from "../../../../src/types/database.types.js";
import {
  compareClassName,
  gradeRank,
  loadClassIndex,
  loadTenant,
  readAll,
} from "../../../_lib/console/directory.js";
import { loadGoalStatus } from "../../../_lib/console/goalStatus.js";
import { loadPendingStudents } from "../../../_lib/console/rosterPending.js";
import { loadServiceUsage } from "../../../_lib/console/serviceUsage.js";
import { loadScopedStudents } from "../../../_lib/console/studentScope.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { TimeZoneRequiredError } from "../../../_lib/timeZone.js";

/** null 을 뺀 값들의 반올림 평균. 값이 없으면 null. */
function average(values: (number | null)[]): number | null {
  const present = values.filter((v) => v !== null);
  return present.length === 0
    ? null
    : Math.round(present.reduce((a, b) => a + b, 0) / present.length);
}

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "이용현황을 불러오지 못했습니다.",
  logLabel: "[console/enrollment/summary]",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentSummary = consoleFactory
  .createApp()
  .get("/", guard, async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const viewerZone = c.var.timeZone;
    if (!viewerZone) throw new TimeZoneRequiredError();

    // 서로 기다릴 필요 없는 읽기는 함께 시작하고, 결과는 예전 차례대로 본다(오류 우선순위가 그대로다).
    // 학생, 학급, 담임 읽기는 기관 정보를 기다리지 않고, 정원 읽기만 학년도가 필요하다.
    const studentsRead = startEarly(loadScopedStudents(admin, actor));
    const classesRead = startEarly(loadClassIndex(admin, actor.tenantId));
    const assignmentsRead = startEarly(
      readAll<
        Pick<Tables<"teacher_class_assignments">, "class_id" | "teacher_id">
      >(
        admin,
        "teacher_class_assignments",
        "class_id, teacher_id",
        (q) => q.eq("tenant_id", actor.tenantId),
        "class_id",
      ),
    );
    const teachersRead = startEarly(
      readAll<Pick<Tables<"teachers">, "id" | "name">>(
        admin,
        "teachers",
        "id, name",
        (q) => q.eq("tenant_id", actor.tenantId),
      ),
    );
    const { schoolYear, orgType } = await loadTenant(admin, actor.tenantId);
    const capacitiesRead = readAll<Pick<Tables<"classes">, "id" | "capacity">>(
      admin,
      "classes",
      "id, capacity",
      (q) => q.eq("tenant_id", actor.tenantId).eq("school_year", schoolYear),
    );
    const [students, classes, capacities, assignments, teachers] =
      await allInOrder(
        studentsRead,
        classesRead,
        capacitiesRead,
        assignmentsRead,
        teachersRead,
      );
    const studentIds = students.map((s) => s.studentId);
    const [pending, usage, goal] = await allInOrder(
      loadPendingStudents(admin, actor, schoolYear, students),
      loadServiceUsage(admin, studentIds),
      loadGoalStatus(admin, studentIds),
    );

    const capacityOf = new Map(capacities.map((cap) => [cap.id, cap.capacity]));
    const teacherName = new Map(teachers.map((t) => [t.id, t.name]));
    const homeroomOf = new Map(
      assignments.map((a) => [
        a.class_id,
        teacherName.get(a.teacher_id) ?? null,
      ]),
    );

    const rows = [...capacityOf.keys()]
      .map((id) => classes.get(id))
      .filter((cls) => !!cls)
      .sort(
        (a, b) =>
          gradeRank(a.grade) - gradeRank(b.grade) ||
          (a.groupName ?? "").localeCompare(b.groupName ?? "", "ko") ||
          compareClassName(a.name, b.name),
      )
      .map((cls) => {
        const members = students.filter((s) => s.classId === cls.id);
        const services = {
          diagnosis: 0,
          goal: 0,
          growth: 0,
          performance: 0,
          selfeval: 0,
          inquiry: 0,
        };
        let joined = 0;
        for (const s of members) {
          const used = usage.get(s.studentId) ?? [];
          if (used.length > 0) joined += 1;
          for (const key of used) services[key] += 1;
        }
        return {
          classId: cls.id,
          grade: cls.grade,
          groupName: cls.groupName,
          className: cls.name,
          homeroomName: homeroomOf.get(cls.id) ?? null,
          total: members.length,
          pendingCount: pending.filter((p) => p.class_id === cls.id).length,
          capacity: capacityOf.get(cls.id) ?? null,
          joined,
          services,
          goalRateAvg: average(
            members.map((s) => goal.get(s.studentId)?.weeklyRate ?? null),
          ),
        };
      });

    return c.json({
      asOf: ymdIn(new Date(), viewerZone),
      orgType,
      classes: rows,
    } satisfies z.output<typeof summaryResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
