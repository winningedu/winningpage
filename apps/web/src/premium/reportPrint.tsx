// 프리미엄 리포트 화면의 PDF. 파일 이름과 인쇄에만 보이는 표지는 서비스마다 학생 화면과 같다.
// 학생 화면은 수행평가 리포트 창, 성장설계 리포트, 자기평가서 리포트, 심화탐구 설계 화면이다. 자기평가서는 문서 안에 표지가 있다.
// 결과 탭은 학생 화면의 최종본(수행평가는 최종 제출본 창, 심화탐구는 보관함 상세)과 같은 이름과 날짜를 쓴다.
// 심화탐구의 결과 표지는 차례에 인쇄되는 칸만 적는다.

import { formatGradeLabel } from "@winning/core/report/formatGradeLabel.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import type { ReportHalf } from "@winning/shared/console/coaching/report.js";
import type { PremiumReportView } from "@winning/shared/premium/reportView.js";
import { normalizeNarrative } from "@/components/growth/report/reportLogic";
import {
  buildPerformanceReportFileName,
  PERFORMANCE_REPORT_NAMES,
} from "@/components/performance/report/reportFileName";
import { formatCoverDate } from "@/components/report/formatCoverDate";
import ReportCoverPage from "@/components/report/ReportCoverPage";
import { archiveName } from "@/components/selfeval/archive/archiveLogic";
import { site } from "@/config/site";
import { buildGrowthPdfFileName } from "@/lib/growth/pdfFileName";
import { pickGradeLabel } from "@/lib/growth/profile";
import { buildInquiryPdfFileName } from "@/lib/inquiry/pdfFileName";
import { buildSelfevalPdfFileName } from "@/lib/selfeval/pdfFileName";

interface PrintProps {
  data: PremiumReportView;
  half: ReportHalf;
}

export function reportPdfFileName({ data, half }: PrintProps): string {
  switch (data.service) {
    case "growth":
      return buildGrowthPdfFileName(
        normalizeNarrative(data.report.narrative)?.theme,
      );
    case "performance":
      return buildPerformanceReportFileName({
        topicTitle: data.topicTitle,
        studentName: data.studentName,
        reportName: performanceNames(half).fileLabel,
      });
    case "selfeval":
      return buildSelfevalPdfFileName(archiveName(data));
    case "inquiry":
      return buildInquiryPdfFileName(
        half === "design" ? "design" : "report",
        data.topicTitle,
      );
  }
}

// 수행평가의 결과는 최종 제출본이다.
const performanceNames = (half: ReportHalf) =>
  PERFORMANCE_REPORT_NAMES[half === "design" ? "design" : "final"];

const date = (iso: string | null) => formatCoverDate(iso, browserTimeZone());

export function ReportPrintCover({ data, half }: PrintProps) {
  const name = { label: "학생명", value: data.studentName };
  switch (data.service) {
    case "growth": {
      const grade = pickGradeLabel({ grade: data.gradeLabel });
      return (
        <ReportCoverPage
          kind="growth"
          title={`${site.brandName}\n성장설계 리포트`}
          infoItems={[
            name,
            { label: "학년", value: formatGradeLabel(grade) },
            { label: "발행일", value: date(data.issuedAt) },
          ]}
        />
      );
    }
    case "performance": {
      const { title } = performanceNames(half);
      const topic = data.topicTitle?.trim();
      const savedAt =
        half === "design" ? data.designSavedAt : data.finalSavedAt;
      return (
        <>
          <div className="hidden print:block">
            <ReportCoverPage
              kind="performance"
              title={topic || `${site.brandName}\n${title}`}
              infoItems={[
                name,
                { label: "학년", value: formatGradeLabel(data.gradeLabel) },
                { label: "저장일", value: date(savedAt) },
              ]}
            />
          </div>
          {/* 수행평가 리포트 창의 인쇄물은 표지 다음 쪽이 제목, 주제, 구분선으로 시작한다. */}
          <div className="hidden flex-col gap-1 border-b border-performance-line pb-4.75 print:flex">
            <h2 className="text-app-section font-semibold text-ink">{title}</h2>
            {data.topicTitle && (
              <p className="text-app-card-title font-medium text-ink-sub">
                {data.topicTitle}
              </p>
            )}
          </div>
        </>
      );
    }
    case "inquiry": {
      const design = half === "design";
      const fallback = design ? "심화탐구 설계 리포트" : "최종 심화탐구 리포트";
      return (
        <ReportCoverPage
          kind={design ? "inquiryDesign" : "inquiryResult"}
          title={data.topicTitle?.trim() || `${site.brandName}\n${fallback}`}
          infoItems={[
            name,
            { label: "학년", value: formatGradeLabel(data.gradeLabel) },
            // 설계 화면의 표지에는 날짜가 없다.
            ...(design
              ? []
              : [{ label: "확정일", value: date(data.completedAt) }]),
          ]}
        />
      );
    }
    case "selfeval":
      return null;
  }
}
