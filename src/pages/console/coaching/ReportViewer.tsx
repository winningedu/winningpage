// W9b 리포트 보기 전용. 학생이 보는 리포트 컴포넌트로 그리되 그 안의 저장, 인쇄 같은 동작은 빼고(readOnly) 인쇄와 내려받기가 없다.
// 단 학습진단만 이 창의 PDF 저장 버튼 하나를 둔다. 서버(POST /api/console/coaching/report-pdf)가 열람 범위를 확인하고 감사 행과 열람자 워터마크를 넣는다.
// 창 폭은 학습진단 A4 시트(70rem)가 들어가게 잡는다. 열람자 이름이 워터마크로 깔리고
// 워터마크는 스크롤하지 않는 겹침 칸이라 글이 길어도 보이는 쪽을 덮는다. 인쇄물에서는 통째로 숨고(@media print), 오른쪽 클릭 메뉴와 글 선택을 막는다.
// 휴대폰에서는 화면 전체를 쓴다.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import GoalMonthlyReportBody, {
  type GrowthReport as GoalMonthlyReport,
} from "@/components/goal/report/GrowthReportBody";
import GrowthDesignReportBody from "@/components/growth/report/ReportBody";
import DesignBody from "@/components/inquiry/design/DesignBody";
import EvaluationBody from "@/components/inquiry/evaluate/EvaluationBody";
import PerformanceReportSurface from "@/components/performance/report/PerformanceReportSurface";
import SectionedReportView, {
  getVisibleSections,
} from "@/components/performance/report/SectionedReportView";
import {
  normalizeScore,
  ScoreCard,
} from "@/components/performance/step5/EvaluationReportModal";
import StoredDiagnosisReport from "@/components/renewal/report/StoredDiagnosisReport";
import SelfevalReportDocument from "@/components/selfeval/report/SelfevalReportDocument";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { buildPrintDocument } from "@/lib/report/buildPrintDocument";
import {
  downloadReportPdf,
  getReportAccessToken,
} from "@/lib/report/downloadReportPdf";
import { browserTimeZone } from "@/lib/time/zone";
import { buildReportFileName } from "@/pages/renewal/reportFileName";
import { useConsoleMe } from "../useConsoleMe";
import type { ListedRow, ServiceKey } from "./types";
import { useReport } from "./useCoaching";

interface ReportPartProps {
  title: string;
  children: ReactNode;
}

interface GoalMonthlyViewProps {
  report: GoalMonthlyReport;
  onMonthChange: (month: string) => void;
}

interface ReportViewerProps {
  studentId: string;
  service: ServiceKey;
  /** 목록 줄 하나의 id. 없으면 가장 최근 리포트다. */
  itemId?: string | undefined;
  /** 목록 줄에서 열었을 때 그 줄의 제목과 칸. 없으면 리포트 제목만 쓴다. */
  row?: ListedRow | undefined;
  fallbackTitle: string;
  onClose: () => void;
}

/** 설계 리포트와 결과 리포트처럼 한 서비스의 리포트 둘을 위아래로 놓는다. */
function ReportPart({ title, children }: ReportPartProps) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="break-words text-app-card-title font-bold text-ink-strong">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** 목표관리 월별 리포트. 주간 탭과 PDF 저장 없이 달 선택만 둔다. */
function GoalMonthlyView({ report, onMonthChange }: GoalMonthlyViewProps) {
  return (
    <GoalMonthlyReportBody
      period="monthly"
      onPeriodChange={noop}
      report={report}
      periodOptions={report.periodOptions}
      activePeriod={report.activePeriod}
      onPeriodKeyChange={onMonthChange}
      readOnly
    />
  );
}

/** 한쪽만 있는 리포트의 없는 쪽(학생 보관함 카드의 '리포트 없음' 라벨과 같은 쓰임). */
function MissingReport({ label }: { label: string }) {
  return <p className="text-app-body text-ink-sub">{label}</p>;
}

const noop = () => {};

const SERVICE_NAME: Record<ServiceKey, string> = {
  diagnosis: "학습진단",
  goal: "목표관리",
  growth: "성장설계",
  performance: "수행평가",
  selfeval: "자기평가",
  inquiry: "심화탐구",
};

const PDF_ENDPOINT = "/api/console/coaching/report-pdf";

// 폼 제출(최상위 내비게이션)은 완료 이벤트가 없어 고정 시간 뒤에 버튼을 되살린다.
const PDF_BUSY_MS = 3000;

const PRINT_RULE =
  "@media print { .coaching-report-viewer { display: none !important; } }";

export default function ReportViewer({
  studentId,
  service,
  itemId,
  row,
  fallbackTitle,
  onClose,
}: ReportViewerProps) {
  const { me } = useConsoleMe();
  // 목표관리 월별 리포트의 달(YYYY-MM). 없으면 서버가 학생 시간대의 이번 달로 연다.
  const [period, setPeriod] = useState<string | undefined>(undefined);
  const report = useReport(studentId, service, itemId, period);
  const mark =
    `${me.teacher?.name ?? me.tenant.name} ${me.teacher?.loginId ?? ""} 열람 전용`.replace(
      /\s+/g,
      " ",
    );
  const title = row?.title ?? report.data?.title ?? fallbackTitle;
  const data = report.data;
  const reportRef = useRef<HTMLDivElement>(null);
  const [pdfState, setPdfState] = useState<"idle" | "busy" | "error">("idle");
  const busyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (busyTimer.current !== null) window.clearTimeout(busyTimer.current);
    },
    [],
  );

  // 캡처 대상은 학생 화면의 PDF 버튼과 같은 인쇄 루트(fd-print-area)다. 워터마크 겹침은 이 밖에 있고 서버가 따로 넣는다.
  const savePdf = async () => {
    const root =
      reportRef.current?.querySelector<HTMLElement>(".fd-print-area");
    if (!root || data?.service !== "diagnosis") return;
    setPdfState("busy");
    busyTimer.current = window.setTimeout(
      () => setPdfState("idle"),
      PDF_BUSY_MS,
    );
    try {
      const accessToken = await getReportAccessToken();
      if (!accessToken) throw new Error("no session");
      const filename = buildReportFileName({
        studentName: null,
        diagnosedAt: data.report.diagnosed_at,
      });
      downloadReportPdf({
        html: buildPrintDocument({ root, title: filename }),
        filename,
        accessToken,
        endpoint: PDF_ENDPOINT,
        extraFields: { studentId, timeZone: browserTimeZone() },
      });
    } catch (error) {
      console.error("[console/report-viewer] PDF 저장 실패:", error);
      if (busyTimer.current !== null) window.clearTimeout(busyTimer.current);
      setPdfState("error");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="bg-black/40 supports-backdrop-filter:backdrop-blur-none"
        className="coaching-report-viewer h-dvh max-w-none gap-0 overflow-hidden rounded-none p-0 select-none sm:h-[90vh] sm:max-w-[76rem] sm:rounded-2xl"
        onContextMenu={(e) => e.preventDefault()}
      >
        <style>{PRINT_RULE}</style>
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-line px-6 py-5">
          <div className="flex min-w-0 flex-col gap-1">
            <DialogTitle className="break-words text-app-section font-semibold text-ink-strong">
              {title}
            </DialogTitle>
            <p
              data-testid="report-meta"
              className="flex flex-wrap gap-x-3 text-app-label text-ink-sub"
            >
              <span>{SERVICE_NAME[service]}</span>
              {row?.facts.map(
                (fact) =>
                  fact.value !== "" && (
                    <span key={fact.label}>{fact.value}</span>
                  ),
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {pdfState === "error" && (
              <p className="text-app-body text-ink-danger">
                PDF를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요
              </p>
            )}
            {data?.service === "diagnosis" && (
              <Button
                type="button"
                variant="outline"
                disabled={pdfState === "busy"}
                onClick={() => void savePdf()}
              >
                PDF 저장
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              닫기
            </Button>
          </div>
        </header>
        <div className="relative min-h-0 min-w-0 flex-1">
          <div className="h-full overflow-y-auto px-6 py-6">
            <div ref={reportRef} className="relative flex flex-col gap-5">
              {report.isPending && (
                <p className="text-app-body text-ink-sub">불러오는 중</p>
              )}
              {report.isError && (
                <p className="text-app-body text-ink-danger">
                  리포트를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
                </p>
              )}
              {report.isSuccess && report.data === null && (
                <p className="text-app-body text-ink-sub">
                  열람할 리포트가 없어요
                </p>
              )}
              {data?.service === "diagnosis" && (
                <StoredDiagnosisReport row={data.report} readOnly />
              )}
              {data?.service === "performance" && (
                <>
                  {!data.design && <MissingReport label="설계 리포트 없음" />}
                  {data.design && (
                    <ReportPart title="설계 리포트">
                      <PerformanceReportSurface>
                        <SectionedReportView
                          sections={getVisibleSections(data.design.sections)}
                        />
                      </PerformanceReportSurface>
                    </ReportPart>
                  )}
                  {data.evaluation && (
                    <ReportPart title="결과 리포트">
                      <PerformanceReportSurface className="flex flex-col gap-10">
                        <ScoreCard
                          score={normalizeScore(data.evaluation.score)}
                          summary={data.evaluation.summary.trim()}
                        />
                        <SectionedReportView
                          sections={getVisibleSections(
                            data.evaluation.sections,
                          )}
                        />
                      </PerformanceReportSurface>
                    </ReportPart>
                  )}
                  {!data.evaluation && (
                    <MissingReport label="결과 리포트 없음" />
                  )}
                </>
              )}
              {data?.service === "inquiry" && (
                <>
                  {!data.design && <MissingReport label="설계 리포트 없음" />}
                  {data.design && (
                    <ReportPart title="설계 리포트">
                      <DesignBody design={data.design} compact />
                    </ReportPart>
                  )}
                  {data.evaluation && (
                    <ReportPart title="결과 리포트">
                      <EvaluationBody evaluation={data.evaluation} compact />
                    </ReportPart>
                  )}
                  {!data.evaluation && (
                    <MissingReport label="결과 리포트 없음" />
                  )}
                </>
              )}
              {data?.service === "goal" && (
                // 서버가 이 화면이 그리는 월별 리포트 모양으로 조립해 보낸다(학생 화면과 같은 본문).
                <GoalMonthlyView
                  report={data.report as unknown as GoalMonthlyReport}
                  onMonthChange={setPeriod}
                />
              )}
              {data?.service === "growth" && (
                <GrowthDesignReportBody
                  detail={{ timeZone: browserTimeZone(), report: data.report }}
                />
              )}
              {data?.service === "selfeval" && (
                <SelfevalReportDocument
                  payload={data.report}
                  studentName={null}
                />
              )}
            </div>
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 grid grid-cols-2 content-around gap-y-24 text-center text-app-label font-semibold text-ink-sub/20 -rotate-12"
          >
            {Array.from({ length: 12 }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 같은 글을 반복해 깐다
              <span key={i}>{mark}</span>
            ))}
          </div>
        </div>
      </DialogContentBox>
    </Dialog>
  );
}
