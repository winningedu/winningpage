// 성장설계, 수행평가, 자기평가, 심화탐구 저장 리포트의 본문. 학생 화면의 리포트 컴포넌트로 그리되 저장, 인쇄, 다시 만들기 같은 동작은 두지 않는다.
// 콘솔의 리포트 보기 창과 프리미엄의 리포트 화면이 함께 쓴다.
// 결과 쪽은 콘솔에서는 평가 리포트, 프리미엄에서는 최종본이다.

import { browserTimeZone } from "@winning/core/time/zone.js";
import type {
  ReportHalf,
  ReportView,
} from "@winning/shared/console/coaching/report.js";
import type { PremiumReportView } from "@winning/shared/premium/reportView.js";
import GrowthDesignReportBody from "@/components/growth/report/ReportBody";
import DesignBody from "@/components/inquiry/design/DesignBody";
import EvaluationBody from "@/components/inquiry/evaluate/EvaluationBody";
import FinalBodySection from "@/components/inquiry/reports/FinalBodySection";
import FinalFieldsTable from "@/components/inquiry/reports/FinalFieldsTable";
import ReportSection from "@/components/inquiry/reports/ReportSection";
import PerformanceReportSurface from "@/components/performance/report/PerformanceReportSurface";
import SectionedReportView, {
  getVisibleSections,
} from "@/components/performance/report/SectionedReportView";
import {
  normalizeScore,
  ScoreCard,
} from "@/components/performance/step5/EvaluationReportModal";
import SelfevalReportDocument from "@/components/selfeval/report/SelfevalReportDocument";
import { submissionBodyEntries } from "@/lib/inquiry/copyText";

interface ServiceReportBodyProps {
  data:
    | Extract<
        ReportView,
        { service: "growth" | "performance" | "selfeval" | "inquiry" }
      >
    | PremiumReportView;
  /** 수행평가와 심화탐구에서 보일 쪽. */
  half: ReportHalf;
  /** 자기평가서 표지와 바닥글의 이름. */
  studentName: string | null;
  /** 성장설계에서 제외한 성적 섹션의 안내를 보인다. */
  parentView?: boolean;
}

export default function ServiceReportBody({
  data,
  half,
  studentName,
  parentView = false,
}: ServiceReportBodyProps) {
  switch (data.service) {
    case "growth":
      return (
        <GrowthDesignReportBody
          detail={{ timeZone: browserTimeZone(), report: data.report }}
          parentView={parentView}
        />
      );
    case "selfeval":
      return (
        <SelfevalReportDocument
          payload={data.report}
          studentName={studentName}
        />
      );
    case "inquiry":
      if (half === "design") {
        return data.design && <DesignBody design={data.design} compact />;
      }
      if ("final" in data) {
        if (!data.final) return null;
        const { fields, sections } = data.final;
        const entries = sections ? submissionBodyEntries(sections) : [];
        return (
          <div className="flex flex-col gap-6">
            {fields && (
              <ReportSection id="report-final-fields" title="확정 저장 내용">
                <FinalFieldsTable fields={fields} />
              </ReportSection>
            )}
            {entries.length > 0 && <FinalBodySection entries={entries} />}
          </div>
        );
      }
      return (
        data.evaluation && (
          <EvaluationBody evaluation={data.evaluation} compact />
        )
      );
    case "performance":
      if (half === "design") {
        return (
          data.design && (
            <PerformanceReportSurface>
              <SectionedReportView
                sections={getVisibleSections(data.design.sections)}
              />
            </PerformanceReportSurface>
          )
        );
      }
      if ("final" in data) {
        return (
          data.final && (
            <PerformanceReportSurface>
              <SectionedReportView
                sections={getVisibleSections(data.final.sections)}
              />
            </PerformanceReportSurface>
          )
        );
      }
      return (
        data.evaluation && (
          <PerformanceReportSurface className="flex flex-col gap-10">
            <ScoreCard
              score={normalizeScore(data.evaluation.score)}
              summary={data.evaluation.summary.trim()}
            />
            <SectionedReportView
              sections={getVisibleSections(data.evaluation.sections)}
            />
          </PerformanceReportSurface>
        )
      );
  }
}
