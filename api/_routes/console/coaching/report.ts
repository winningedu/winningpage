// GET /api/console/coaching/report?studentId=&service=
//
// W9b 리포트 보기 전용. 학생이 쓰는 서비스의 가장 최근 리포트를 글로만 돌려준다(인쇄와 내려받기 없음).
// 열람마다 report_view 접근 로그를 남기고(교 #66) 남기지 못하면 500 이라 리포트를 보여 주지 않는다.
// 범위는 코칭 조회와 같다. 목표관리는 저장된 리포트가 없어 404 NO_REPORT 다.

import type { z } from "zod";
import {
  coachingReportQuerySchema,
  type coachingReportResponseSchema,
} from "../../../../shared/console/coaching/report.js";
import type { ServiceKey } from "../../../../shared/console/coaching.js";
import { COACHING_ERROR } from "../../../../shared/console/contract.js";
import type { Tables } from "../../../../src/types/database.types.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { readAll, readLatest } from "../../../_lib/console/directory.js";
import {
  flattenText,
  type ReportSection,
  reportSections,
} from "../../../_lib/console/reportView.js";
import { loadServiceUsage } from "../../../_lib/console/serviceUsage.js";
import { requireScopedEnrollment } from "../../../_lib/console/studentScope.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const TITLE: Record<ServiceKey, string> = {
  diagnosis: "학습진단 리포트",
  goal: "목표관리 리포트",
  growth: "성장설계 리포트",
  performance: "수행평가 리포트",
  selfeval: "자기평가 리포트",
  inquiry: "심화탐구 리포트",
};

async function loadReport(
  admin: Parameters<typeof readAll>[0],
  service: ServiceKey,
  studentId: string,
): Promise<{ summary: string; sections: ReportSection[] } | null> {
  switch (service) {
    case "diagnosis": {
      const row = await readLatest<
        Pick<Tables<"diagnosis_reports">, "payload">
      >(admin, "diagnosis_reports", "payload", (q) =>
        q.eq("profile_id", studentId),
      );
      const payload = isRecord(row?.payload) ? row.payload : undefined;
      if (!payload) return null;
      const readiness = isRecord(payload.readiness)
        ? payload.readiness
        : undefined;
      const sections = [
        { title: "요약", text: flattenText(payload.headlineLines) },
        {
          title: "학교생활 준비도",
          text: flattenText(readiness?.summaryLines),
        },
      ].filter((s) => s.text !== "");
      return { summary: "", sections };
    }
    case "growth": {
      const row = await readLatest<Pick<Tables<"growth_reports">, "sections">>(
        admin,
        "growth_reports",
        "sections",
        (q) => q.eq("profile_id", studentId).eq("status", "completed"),
      );
      return row
        ? { summary: "", sections: reportSections(row.sections) }
        : null;
    }
    case "performance": {
      const sessions = await readAll<
        Pick<Tables<"performance_sessions">, "id">
      >(admin, "performance_sessions", "id", (q) =>
        q.eq("profile_id", studentId),
      );
      const ids = sessions.map((s) => s.id);
      if (ids.length === 0) return null;
      const row = await readLatest<
        Pick<Tables<"performance_reports">, "summary" | "sections">
      >(admin, "performance_reports", "summary, sections", (q) =>
        q.in("session_id", ids).eq("report_type", "evaluation"),
      );
      return row
        ? { summary: row.summary ?? "", sections: reportSections(row.sections) }
        : null;
    }
    case "inquiry": {
      const row = await readLatest<Pick<Tables<"inquiry_reports">, "sections">>(
        admin,
        "inquiry_reports",
        "sections",
        (q) => q.eq("profile_id", studentId),
      );
      return row
        ? { summary: "", sections: reportSections(row.sections) }
        : null;
    }
    case "selfeval": {
      const row = await readLatest<
        Pick<Tables<"selfeval_reports">, "sections">
      >(admin, "selfeval_reports", "sections", (q) =>
        q.eq("profile_id", studentId),
      );
      return row
        ? { summary: "", sections: reportSections(row.sections) }
        : null;
    }
    default:
      return null;
  }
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
    const { studentId, service } = c.req.valid("query");
    await requireScopedEnrollment(admin, actor, studentId);

    const used =
      (await loadServiceUsage(admin, [studentId])).get(studentId) ?? [];
    const report = used.includes(service)
      ? await loadReport(admin, service, studentId)
      : null;
    if (!report || (report.summary === "" && report.sections.length === 0)) {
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
        meta: { service },
      },
    );
    return c.json({
      title: TITLE[service],
      ...report,
    } satisfies z.output<typeof coachingReportResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
