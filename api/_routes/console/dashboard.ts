// GET /api/console/dashboard?grade=&groupId=&classId=
//
// W5 대시보드 집계(교 #20, #22, #30~#32). 범위 안 학생의 서비스 이용, 목표시간 달성율 3단계, 서비스별 인원.
// 범위는 올해 학급에 배정된 재학생이다. 담임은 담당 학급만, 학교 관리자와 본사 대행은 기관 전체이고
// grade, groupId, classId 로 좁힌다. 담당 밖 classId 는 404 로 숨긴다. 학생 이름은 내보내지 않는다.
// 주간 목표시간 달성율은 goalRate.ts 한 곳의 계산을 쓴다(교 #5, 결정 59).

import type { z } from "zod";
import {
  dashboardQuerySchema,
  type dashboardResponseSchema,
} from "../../../shared/console/dashboard.js";
import { ymdIn } from "../../../src/lib/time/day.js";
import type { Tables } from "../../../src/types/database.types.js";
import { loadTenant, readAll } from "../../_lib/console/directory.js";
import {
  gradeFilterMatches,
  MIXED_GRADE,
} from "../../_lib/console/enrollmentInput.js";
import { rateBucket } from "../../_lib/console/goalRate.js";
import { loadGoalStatus } from "../../_lib/console/goalStatus.js";
import { outOfScope, scopeQuery } from "../../_lib/console/scope.js";
import {
  loadServiceUsage,
  SERVICE_KEYS,
} from "../../_lib/console/serviceUsage.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";
import { TimeZoneRequiredError } from "../../_lib/timeZone.js";

type ClassRow = Pick<Tables<"classes">, "id" | "grade" | "group_id">;

type EnrollmentRow = Pick<
  Tables<"student_enrollments">,
  "student_id" | "class_id" | "grade"
>;

const guard = consoleAuth({
  unhandledMessage: "대시보드를 불러오지 못했습니다.",
  logLabel: "[console/dashboard]",
  headers: { "Cache-Control": "no-store" },
});

export const dashboard = consoleFactory
  .createApp()
  .get("/", guard, validate("query", dashboardQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const viewerZone = c.var.timeZone;
    if (!viewerZone) throw new TimeZoneRequiredError();

    const query = c.req.valid("query");
    const grade = query.grade;
    const groupId = query.groupId || undefined;
    const classId = query.classId || undefined;

    const { schoolYear } = await loadTenant(admin, actor.tenantId);
    // 학급 읽기와 학적 읽기는 서로 필요하지 않아 함께 시작한다. 담당 밖 classId 의 404 는 둘이 끝난 뒤 가린다.
    const [classes, enrollments] = await Promise.all([
      readAll<ClassRow>(admin, "classes", "id, grade, group_id", (q) =>
        scopeQuery(q, actor, { classColumn: "id" }).eq(
          "school_year",
          schoolYear,
        ),
      ),
      readAll<EnrollmentRow>(
        admin,
        "student_enrollments",
        "student_id, class_id, grade",
        (q) =>
          q
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .eq("status", "active"),
      ),
    ]);
    if (classId !== undefined && !classes.some((c) => c.id === classId)) {
      throw outOfScope();
    }
    const classIds = new Set(
      classes
        .filter(
          (c) =>
            (classId === undefined || c.id === classId) &&
            // 학년은 학생의 학년으로 거르고(아래), 다학년만 학급 학년으로 가른다.
            (grade !== MIXED_GRADE || c.grade === null) &&
            (groupId === undefined || c.group_id === groupId),
        )
        .map((c) => c.id),
    );

    const classGradeById = new Map(classes.map((c) => [c.id, c.grade]));
    const studentIds = enrollments
      .filter(
        (e) =>
          e.class_id !== null &&
          classIds.has(e.class_id) &&
          gradeFilterMatches(grade, e.grade, classGradeById.get(e.class_id)),
      )
      .map((e) => e.student_id);

    const usage = await loadServiceUsage(admin, studentIds);
    const counts = new Map(SERVICE_KEYS.map((k) => [k, 0]));
    let usingCount = 0;
    const goalStudents: string[] = [];
    for (const [id, keys] of usage) {
      if (keys.length > 0) usingCount += 1;
      if (keys.includes("goal")) goalStudents.push(id);
      for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
    }

    const today = ymdIn(new Date(), viewerZone);
    const goal = await loadGoalStatus(admin, goalStudents);
    // 목표 설정일이 없어 달성율이 없는 학생은 평균과 구간에서 뺀다(결정 62).
    const rates = goalStudents.flatMap((id) => {
      const rate = goal.get(id)?.weeklyRate;
      return rate === null || rate === undefined ? [] : [rate];
    });
    const buckets = { low: 0, mid: 0, high: 0 };
    for (const rate of rates) buckets[rateBucket(rate)] += 1;

    return c.json({
      asOf: today,
      usage: { usingCount, totalCount: studentIds.length },
      goal: {
        userCount: goalStudents.length,
        average:
          rates.length > 0
            ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)
            : null,
        buckets,
      },
      services: SERVICE_KEYS.map((key) => ({
        key,
        count: counts.get(key) ?? 0,
      })),
    } satisfies z.output<typeof dashboardResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
