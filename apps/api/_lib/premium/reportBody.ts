// 프리미엄 리포트의 본문. 성장설계와 자기평가는 콘솔과 같은 조립을 쓴다.
// 수행평가와 심화탐구는 평가 리포트를 읽지 않고 설계 리포트와 최종본만 조립한다.
// 부르는 쪽이 그 사람이 볼 수 있는 리포트인지 먼저 본다.

import type { Tables } from "@winning/core/db/database.types.js";
import { isRecord } from "@winning/shared/common/isRecord.js";
import {
  inquiryReportSchema,
  performanceReportSchema,
} from "@winning/shared/console/coaching/report.js";
import { activityFieldsSchema } from "@winning/shared/inquiry/contract.js";
import type { PremiumReportViewService } from "@winning/shared/premium/reportView.js";
import {
  loadInquiryDesign,
  loadServiceReport,
} from "#api/_lib/console/serviceReport.js";
import { mustRead } from "#api/_lib/db/must.js";
import {
  loadDraftSubmission,
  loadLatestSubmission,
  loadReport,
  loadSession,
} from "#api/_lib/inquiry/db.js";
import { toSubmissionView } from "#api/_lib/inquiry/views.js";
import type { Db } from "#api/_lib/types.js";

/** 저장 값은 개인정보일 수 있어 어긋난 경로만 남긴다. */
function logInvalid(
  service: PremiumReportViewService,
  issues: { path: PropertyKey[] }[],
) {
  console.error(
    `[premium/report] stored ${service} report invalid:`,
    issues.map((issue) => issue.path.join(".")),
  );
}

async function performanceBody(db: Db, sessionId: string) {
  const rows = await mustRead<
    Pick<Tables<"performance_reports">, "report_type" | "sections">[]
  >(
    db
      .from("performance_reports")
      .select("report_type, sections")
      .eq("session_id", sessionId)
      .in("report_type", ["design", "final_submission"]),
    "premium report performance body",
  );
  if (rows.length === 0) return null;
  // 저장 봉투({ sections, ... })에서 학생 화면이 그리는 칸만 꺼낸다.
  const body = (type: string) => {
    const row = rows.find((r) => r.report_type === type);
    if (!row) return null;
    return {
      sections: isRecord(row.sections) ? row.sections.sections : undefined,
    };
  };
  const design = performanceReportSchema.shape.design.safeParse(body("design"));
  const final = performanceReportSchema.shape.design.safeParse(
    body("final_submission"),
  );
  if (!design.success || !final.success) {
    logInvalid("performance", (design.error ?? final.error)?.issues ?? []);
    return null;
  }
  return {
    service: "performance" as const,
    title: "수행평가 리포트",
    design: design.data,
    final: final.data,
  };
}

// 확정 저장 내용과 최종 본문은 학생 보관함 상세(inquiry/reports)와 같은 곳에서 읽는다.
async function inquiryBody(db: Db, studentId: string, sessionId: string) {
  const row = await loadSession(db, studentId, sessionId);
  if (!row) return null;
  const [design, finalReport, submission] = await Promise.all([
    loadInquiryDesign(db, studentId, row),
    row.final_report_id ? loadReport(db, studentId, row.final_report_id) : null,
    // 최종 본문은 확정한 세션에만 있다.
    row.status === "completed"
      ? loadDraftSubmission(db, studentId, row.id).then(
          (draft) => draft ?? loadLatestSubmission(db, studentId, row.id),
        )
      : null,
  ]);
  const designView = inquiryReportSchema.shape.design.safeParse(design);
  const fields = activityFieldsSchema
    .nullable()
    .safeParse(finalReport?.sections ?? null);
  if (!designView.success || !fields.success) {
    logInvalid("inquiry", (designView.error ?? fields.error)?.issues ?? []);
    return null;
  }
  const sections = submission ? toSubmissionView(submission).sections : null;
  const final =
    fields.data || sections ? { fields: fields.data, sections } : null;
  if (!designView.data && !final) return null;
  return {
    service: "inquiry" as const,
    title: "심화탐구 리포트",
    design: designView.data,
    final,
  };
}

export async function loadPremiumReportBody(
  db: Db,
  service: PremiumReportViewService,
  studentId: string,
  id: string,
  options: { parent: boolean },
) {
  if (service === "performance") return performanceBody(db, id);
  if (service === "inquiry") return inquiryBody(db, studentId, id);
  return loadServiceReport(db, service, studentId, id, undefined, options);
}
