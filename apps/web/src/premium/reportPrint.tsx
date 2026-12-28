// 프리미엄 리포트 화면의 PDF. 파일 이름과 인쇄에만 보이는 표지는 서비스마다 학생 화면의 규칙을 쓴다.
// 자기평가서는 문서 안에 표지가 있다.

import type { ReportHalf } from "@winning/shared/console/coaching/report.js";
import type { PremiumReportView } from "@winning/shared/premium/reportView.js";
import { normalizeNarrative } from "@/components/growth/report/reportLogic";
import {
  buildPerformanceReportFileName,
  PERFORMANCE_REPORT_NAMES,
} from "@/components/performance/report/reportFileName";
import ReportCoverPage from "@/components/report/ReportCoverPage";
import { site } from "@/config/site";
import { buildGrowthPdfFileName } from "@/lib/growth/pdfFileName";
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
        studentName: data.studentName,
        reportName: PERFORMANCE_REPORT_NAMES[half].fileLabel,
      });
    case "selfeval":
      return buildSelfevalPdfFileName(data.report.cover.subjectTitle);
    case "inquiry":
      return buildInquiryPdfFileName(
        half === "design" ? "design" : "report",
        data.design?.overview.topicTitle,
      );
  }
}

export function ReportPrintCover({ data, half }: PrintProps) {
  const infoItems = [{ label: "학생명", value: data.studentName }];
  switch (data.service) {
    case "growth":
      return (
        <ReportCoverPage
          kind="growth"
          title={`${site.brandName}\n성장설계 리포트`}
          infoItems={infoItems}
        />
      );
    case "performance": {
      const { title } = PERFORMANCE_REPORT_NAMES[half];
      return (
        <>
          <div className="hidden print:block">
            <ReportCoverPage
              kind="performance"
              title={`${site.brandName}\n${title}`}
              infoItems={infoItems}
            />
          </div>
          {/* 수행평가 리포트 창의 인쇄물은 표지 다음 쪽이 제목과 구분선으로 시작한다. */}
          <h2 className="hidden border-b border-performance-line pb-4.75 text-app-section font-semibold text-ink print:block">
            {title}
          </h2>
        </>
      );
    }
    case "inquiry": {
      const fallback =
        half === "design" ? "심화탐구 설계 리포트" : "심화탐구 기록";
      return (
        <ReportCoverPage
          kind={half === "design" ? "inquiryDesign" : "inquiryRecord"}
          title={
            data.design?.overview.topicTitle.trim() ||
            `${site.brandName}\n${fallback}`
          }
          infoItems={infoItems}
        />
      );
    }
    case "selfeval":
      return null;
  }
}
