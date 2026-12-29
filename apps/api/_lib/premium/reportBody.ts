// 프리미엄 리포트의 본문. 성장설계, 자기평가, 심화탐구는 콘솔과 같은 조립을 쓴다.
// 수행평가는 평가 리포트를 읽지 않고 설계 리포트와 최종 제출본만 조립한다.
// 부르는 쪽이 그 사람이 볼 수 있는 리포트인지 먼저 본다.

import type { Tables } from "@winning/core/db/database.types.js";
import { isRecord } from "@winning/shared/common/isRecord.js";
import { performanceReportSchema } from "@winning/shared/console/coaching/report.js";
import type { PremiumReportViewService } from "@winning/shared/premium/reportView.js";
import { loadServiceReport } from "#api/_lib/console/serviceReport.js";
import { mustRead } from "#api/_lib/db/must.js";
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

export async function loadPremiumReportBody(
  db: Db,
  service: PremiumReportViewService,
  studentId: string,
  id: string,
  options: { parent: boolean },
) {
  if (service === "performance") return performanceBody(db, id);
  return loadServiceReport(db, service, studentId, id, undefined, options);
}
