// GET /api/console/coaching/report?studentId=&service=
//
// W9b 리포트 보기 전용. 학생이 쓰는 서비스의 가장 최근 저장 리포트를 학생 화면의 리포트 컴포넌트가 읽는 모양으로 돌려준다(인쇄와 내려받기 없음).
// 리포트 조립은 _lib/console/serviceReport.ts 가 한다. 만들 수 없으면 404 NO_REPORT 로 답한다.
// 열람마다 report_view 접근 로그를 남기고(교 #66) 남기지 못하면 500 이라 리포트를 보여 주지 않는다.
// 범위는 코칭 조회와 같다.

import {
  coachingReportQuerySchema,
  type ReportView,
} from "@winning/shared/console/coaching/report.js";
import { COACHING_ERROR } from "@winning/shared/console/contract.js";
import { writeConsoleAuditLog } from "#api/_lib/console/audit.js";
import { outOfScope } from "#api/_lib/console/scope.js";
import { loadServiceReport } from "#api/_lib/console/serviceReport.js";
import { loadServiceUsage } from "#api/_lib/console/serviceUsage.js";
import { requireScopedEnrollment } from "#api/_lib/console/studentScope.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";

/** 열람 로그의 meta. 줄 id 로 열었으면 id 를, 목표관리는 실제로 보여 준 달을 함께 남긴다. */
function auditMeta(report: ReportView, itemId: string | undefined) {
  if (itemId !== undefined) return { service: report.service, itemId };
  if (report.service === "goal") {
    return { service: report.service, period: report.report.activePeriod };
  }
  return { service: report.service };
}

const guard = consoleAuth({
  unhandledMessage: "리포트를 불러오지 못했습니다.",
  logLabel: "[console/coaching/report]",
  headers: { "Cache-Control": "no-store" },
});

export const coachingReport = consoleFactory
  .createApp()
  .get("/", guard, validate("query", coachingReportQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { studentId, service, itemId, period } = c.req.valid("query");
    await requireScopedEnrollment(admin, actor, studentId, {
      includeExtra: true,
    });

    const used =
      (await loadServiceUsage(admin, [studentId])).get(studentId) ?? [];
    const report = used.includes(service)
      ? await loadServiceReport(admin, service, studentId, itemId, period)
      : null;
    // 줄 id 로 연 리포트가 없으면 남의 줄이거나 없는 줄이라 범위 밖과 같은 404 NOT_FOUND 로 답한다(있는지 알려 주지 않는다).
    if (!report && itemId !== undefined) throw outOfScope();
    if (!report) {
      throw new ProblemError(
        404,
        "열람할 리포트가 없습니다.",
        COACHING_ERROR.NO_REPORT,
      );
    }

    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "report_view",
        resourceKey: "coachingReport",
        targetId: studentId,
        meta: auditMeta(report, itemId),
      },
    );
    return c.json(report);
  })
  .all("/", methodNotAllowed("GET"));
