// GET /api/console/coaching?studentId=
//
// W9 개인종합코칭. 학생 한 명의 6종 서비스 자료를 코칭 판정 엔진(api/_lib/console/coaching.ts)에 넣은 결과.
// 담임은 현재 담당 학급의 학생만, 학교 관리자와 본사 대행은 기관 전체를 본다. 범위 밖과 졸업생은 404.
// 여는 일은 접근 로그에 남기고(결정 66) 남기지 못하면 500 이다.
// 이름은 담임만 실명이고 그 밖에는 서버에서 가린다. 자료가 없는 지표는 판정에서 빠진다(결정 4).

import type { z } from "zod";
import {
  coachingQuerySchema,
  type coachingResponseSchema,
} from "../../../shared/console/coaching.js";
import { writeConsoleAuditLog } from "../../_lib/console/audit.js";
import { summaryLine, urgencyOfAreas } from "../../_lib/console/coaching.js";
import { buildCoaching } from "../../_lib/console/coachingBuild.js";
import {
  loadClassIndex,
  loadHomeroomName,
  loadProfileNames,
} from "../../_lib/console/directory.js";
import { displayNameFor } from "../../_lib/console/maskName.js";
import { loadServiceUsage } from "../../_lib/console/serviceUsage.js";
import { requireScopedEnrollment } from "../../_lib/console/studentScope.js";
import type { ServiceKey } from "../../_lib/console/types.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";
import { TimeZoneRequiredError } from "../../_lib/timeZone.js";

const guard = consoleAuth({
  unhandledMessage: "개인종합코칭을 불러오지 못했습니다.",
  logLabel: "[console/coaching]",
  headers: { "Cache-Control": "no-store" },
});

/** 강점과 약점은 점수가 있는 축에서만 고른다. 축 객체는 그대로 내려간다. */
function scoredAxis<T extends { score: number | null }>(
  axis: T | null,
): (T & { score: number }) | null {
  return axis !== null && axis.score !== null
    ? { ...axis, score: axis.score }
    : null;
}

export const coaching = consoleFactory
  .createApp()
  .get("/", guard, validate("query", coachingQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const viewerZone = c.var.timeZone;
    if (!viewerZone) throw new TimeZoneRequiredError();

    const { studentId } = c.req.valid("query");
    const enrollment = await requireScopedEnrollment(admin, actor, studentId, {
      includeExtra: true,
    });

    const [classes, names, usage, homeroomName] = await Promise.all([
      loadClassIndex(admin, actor.tenantId),
      loadProfileNames(admin, [studentId]),
      loadServiceUsage(admin, [studentId]),
      loadHomeroomName(admin, actor.tenantId, enrollment.class_id),
    ]);
    const used = usage.get(studentId) ?? [];
    const cls = enrollment.class_id
      ? classes.get(enrollment.class_id)
      : undefined;

    const built = await buildCoaching(
      admin,
      studentId,
      used,
      enrollment.grade,
      viewerZone,
    );
    const {
      data: { targets, lastSeenAt, diagnosisAreas },
      axesResult,
      verdicts,
      type,
      competencies,
      text,
      signal,
      subLine,
      week,
    } = built;
    const { serviceCards, ...rest } = text;
    const serviceState = (key: ServiceKey) =>
      used.includes(key) ? "using" : "not_joined";

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      { action: "view", resourceKey: "coaching", targetId: studentId },
    );

    return c.json({
      text: rest,
      serviceCards,
      student: {
        id: studentId,
        name: displayNameFor(actor, names.get(studentId) ?? ""),
        grade: enrollment.grade,
        groupName: cls?.groupName ?? null,
        className: cls?.name ?? null,
        number: enrollment.number,
        homeroomName,
        servicesUsed: used.length,
        services: {
          diagnosis: serviceState("diagnosis"),
          goal: serviceState("goal"),
          growth: serviceState("growth"),
          performance: serviceState("performance"),
          selfeval: serviceState("selfeval"),
          inquiry: serviceState("inquiry"),
        },
        targets,
        lastSeenAt,
      },
      verdicts,
      signal,
      signalSubLine: subLine,
      coachingType: type,
      summary: summaryLine(axesResult),
      axes: axesResult.axes,
      highlights: {
        strongest: scoredAxis(axesResult.strongest),
        weakest: scoredAxis(axesResult.weakest),
      },
      competencies,
      goalWeek: week ?? null,
      diagnosisUrgency: diagnosisAreas ? urgencyOfAreas(diagnosisAreas) : null,
    } satisfies z.output<typeof coachingResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
