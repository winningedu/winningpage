// GET /api/console/coaching/service?studentId=&service=
//
// W9a 서비스 상세 창. 서비스는 diagnosis, goal, growth, performance, selfeval, inquiry 중 하나다.
// 범위는 코칭 조회와 같다(담임은 현재 담당 학급, 학교 관리자와 대행은 기관 전체, 범위 밖은 404).
// 학생이 쓰지 않는 서비스는 404 SERVICE_NOT_USED 다(그 카드에는 상세 버튼이 없다).
// 여는 일은 접근 로그에 남기고(결정 66) 남기지 못하면 500 이다.

import {
  coachingServiceQuerySchema,
  type coachingServiceResponseSchema,
} from "@winning/shared/console/coaching/service.js";
import { COACHING_ERROR } from "@winning/shared/console/contract.js";
import type { z } from "zod";
import { writeConsoleAuditLog } from "#api/_lib/console/audit.js";
import { buildCoaching } from "#api/_lib/console/coachingBuild.js";
import { loadReportRows } from "#api/_lib/console/reportList.js";
import { serviceDetail } from "#api/_lib/console/serviceDetail.js";
import { loadServiceUsage } from "#api/_lib/console/serviceUsage.js";
import { requireScopedEnrollment } from "#api/_lib/console/studentScope.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

const guard = consoleAuth({
  unhandledMessage: "서비스 상세를 불러오지 못했습니다.",
  logLabel: "[console/coaching/service]",
  headers: { "Cache-Control": "no-store" },
});

export const coachingService = consoleFactory
  .createApp()
  .get("/", guard, validate("query", coachingServiceQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const viewerZone = c.var.timeZone;
    if (!viewerZone) throw new TimeZoneRequiredError();

    const { studentId, service } = c.req.valid("query");
    const enrollment = await requireScopedEnrollment(admin, actor, studentId, {
      includeExtra: true,
    });

    const used =
      (await loadServiceUsage(admin, [studentId])).get(studentId) ?? [];
    const detail = used.includes(service)
      ? serviceDetail(
          service,
          await buildCoaching(
            admin,
            studentId,
            used,
            enrollment.grade,
            viewerZone,
          ),
          await loadReportRows(admin, service, studentId, viewerZone),
        )
      : null;
    if (!detail) {
      throw new ProblemError(
        404,
        "이용 중인 서비스가 아닙니다.",
        COACHING_ERROR.SERVICE_NOT_USED,
      );
    }
    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "view",
        resourceKey: "coachingService",
        targetId: studentId,
        meta: { service },
      },
    );
    return c.json({ detail } satisfies z.output<
      typeof coachingServiceResponseSchema
    >);
  })
  .all("/", methodNotAllowed("GET"));
