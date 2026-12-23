import { useQuery } from "@tanstack/react-query";
import { formatGradeLabel } from "@winning/core/report/formatGradeLabel.js";
import { Link, Navigate, useParams } from "react-router";
import GoalPageHeader from "@/components/goal/GoalPageHeader";
import {
  useGrowthScreenStep,
  useGrowthShell,
} from "@/components/growth/GrowthShellContext";
import { GROWTH_PATHS } from "@/components/growth/growthPaths";
import ReportBody from "@/components/growth/report/ReportBody";
import { normalizeNarrative } from "@/components/growth/report/reportLogic";
import { growthReportDetailQuery } from "@/components/growth/report/reportQuery";
import { formatKoreanDate } from "@/components/growth/reports/reportsLogic";
import { formatCoverDate } from "@/components/report/formatCoverDate";
import PdfSaveButton from "@/components/report/PdfSaveButton";
import ReportCoverPage from "@/components/report/ReportCoverPage";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { site } from "@/config/site";
import { useSession } from "@/context/SessionContext";
import { buildGrowthPdfFileName } from "@/lib/growth/pdfFileName";
import { GrowthApiError } from "@/lib/growth/queries";
import { useReportPdfSave } from "@/lib/report/useReportPdfSave";
import { cn } from "@/lib/utils";

const DEFAULT_TITLE = "성장설계 리포트";

// 경로: /app/growth/reports/:reportId (진행단계 5, 리포트)
export default function ReportPage() {
  useGrowthScreenStep(5);
  const { userId } = useSession();
  const { reportId } = useParams();
  const { latestCompletedReportId, studentName, gradeLabel } = useGrowthShell();
  // 실행계획은 최신 완료 회차 것만 있다. 최신을 아직 모르면(null) 숨기지 않는다.
  const isOlderReport =
    latestCompletedReportId !== null && latestCompletedReportId !== reportId;
  const { data, error, isError, refetch } = useQuery(
    growthReportDetailQuery(userId ?? null, reportId),
  );

  const report = data?.report;
  const theme = normalizeNarrative(report?.narrative)?.theme;
  const pdf = useReportPdfSave(buildGrowthPdfFileName(theme), "growth");

  if (error instanceof GrowthApiError && error.result.kind === "error") {
    if (error.result.code === "REPORT_NOT_COMPLETED")
      return <Navigate to={GROWTH_PATHS.generate} replace />;
    if (error.result.status === 404)
      return <Navigate to={GROWTH_PATHS.reports} replace />;
  }

  const issued = data
    ? formatKoreanDate(data.report.issuedAt, data.timeZone)
    : "";
  const subcopy = [
    issued ? `${issued} 발행` : "",
    report?.range?.description ?? "",
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <GoalPageHeader
        title={theme ?? DEFAULT_TITLE}
        subcopy={subcopy || undefined}
        actions={
          <>
            {data && (
              <PdfSaveButton onClick={pdf.save} isPreparing={pdf.isPreparing} />
            )}
            <Link
              to={GROWTH_PATHS.reports}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-10 px-5 text-app-label",
              )}
            >
              지난 리포트
            </Link>
            {!isOlderReport && (
              <Link
                to={GROWTH_PATHS.plan}
                className={cn(buttonVariants(), "h-10 px-5 text-app-label")}
              >
                실행계획 보기
              </Link>
            )}
          </>
        }
      />
      <div className="mx-auto w-full max-w-[83.75rem] px-4 pb-12 md:px-12">
        {isError ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-xl border border-border bg-white p-6"
          >
            <p className="text-app-body text-ink-strong">
              리포트를 불러오지 못했어요.
            </p>
            <Button variant="outline" onClick={() => refetch()}>
              다시 시도
            </Button>
          </div>
        ) : !data ? (
          <div aria-busy="true" className="flex flex-col gap-4">
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        ) : (
          <>
            <div ref={pdf.contentRef}>
              <ReportCoverPage
                kind="growth"
                title={`${site.brandName}\n성장설계 리포트`}
                infoItems={[
                  { label: "학생명", value: studentName },
                  { label: "학년", value: formatGradeLabel(gradeLabel) },
                  {
                    label: "발행일",
                    value:
                      formatCoverDate(report?.issuedAt, data.timeZone) ?? "",
                  },
                ]}
              />
              <ReportBody detail={data} />
            </div>
            <div className="mt-8 flex justify-center">
              {isOlderReport ? (
                <p className="text-app-label text-ink-sub">
                  실행계획은 최신 회차에서 볼 수 있어요
                </p>
              ) : (
                <Link
                  to={GROWTH_PATHS.plan}
                  className={cn(buttonVariants(), "h-12 px-8 text-app-body")}
                >
                  실행계획 보기
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
