// W9b 리포트 보기 전용. 학생이 보는 리포트 컴포넌트로 그리되 그 안의 저장, 인쇄 같은 동작은 빼고(readOnly) 인쇄와 내려받기가 없다.
// 단 학습진단만 이 창의 PDF 저장 버튼 하나를 둔다. 서버(POST /api/console/coaching/report-pdf)가 열람 범위를 확인하고 감사 행과 열람자 워터마크를 넣는다.
// 틀은 머리글(제목, 서비스와 줄 정보, 설계 결과 선택, 목차 단추, 닫기)과 스크롤 칸 하나다. 스크롤 칸은 왼쪽 요약, 본문, 오른쪽 목차 세 칸이다.
// 창 폭은 학습진단 A4 시트(70rem)가 들어가게 잡는다. 열람자 이름이 워터마크로 깔리고
// 워터마크는 스크롤하지 않는 겹침 칸이라 글이 길어도 보이는 쪽을 덮는다. 인쇄물에서는 통째로 숨고(@media print), 오른쪽 클릭 메뉴와 글 선택을 막는다.
// 휴대폰에서는 화면 전체를 쓴다.

import { browserTimeZone } from "@winning/core/time/zone.js";
import { useEffect, useRef, useState } from "react";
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
import {
  ContentsMenu,
  ContentsRail,
} from "@/pages/console/coaching/ReportContents";
import ReportNotes from "@/pages/console/coaching/ReportNotes";
import ReportTabs from "@/pages/console/coaching/ReportTabs";
import { SERVICE_NAMES } from "@/pages/console/coaching/serviceNames";
import {
  buildNotes,
  repeatsHeadline,
} from "@/pages/console/coaching/summaryNotes";
import type {
  ListedRow,
  ReportHalf,
  ServiceKey,
} from "@/pages/console/coaching/types";
import { useReport } from "@/pages/console/coaching/useCoaching";
import { useReportContents } from "@/pages/console/coaching/useReportContents";
import { useConsoleMe } from "@/pages/console/useConsoleMe";
import { buildReportFileName } from "@/pages/renewal/reportFileName";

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

const noop = () => {};

// 글 리포트의 본문 최대 폭. 수행평가는 학생 리포트 창 본문(max-w-282), 심화탐구는 학생 보관함 상세(83.75rem)와 같다.
const TEXT_REPORT_WIDTH: Partial<Record<ServiceKey, string>> = {
  performance: "max-w-[70.5rem]",
  inquiry: "max-w-[83.75rem]",
};

const PDF_ENDPOINT = "/api/console/coaching/report-pdf";

// 폼 제출(최상위 내비게이션)은 완료 이벤트가 없어 고정 시간 뒤에 버튼을 되살린다.
const PDF_BUSY_MS = 3000;

// 열람자 표시를 까는 자리. 글자 가운데를 자리에 맞추므로 양쪽 끝이 잘리지 않는다.
// 좁은 화면(390px)은 글이 창 폭의 절반을 넘어 가운데 한 줄에 여섯 개를 쌓고, sm 부터는 왼쪽(28%)과 오른쪽(72%) 두 줄에 흩는다.
const WATERMARK_SPOTS: readonly string[] = [
  "left-1/2 top-[8%] sm:left-[28%] sm:top-[14%]",
  "left-1/2 top-[24%] sm:left-[72%] sm:top-[22%]",
  "left-1/2 top-[40%] sm:left-[28%] sm:top-[44%]",
  "left-1/2 top-[56%] sm:left-[72%] sm:top-[54%]",
  "left-1/2 top-[72%] sm:left-[28%] sm:top-[76%]",
  "left-1/2 top-[88%] sm:left-[72%] sm:top-[86%]",
];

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
  const [chosenHalf, setChosenHalf] = useState<ReportHalf | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  // 글 리포트는 학생 화면이 쓰는 폭까지만 늘리고, 설계된 문서(학습진단, 목표관리, 성장설계, 자기평가)는 학생 화면의 폭 그대로 둔다.
  const textWidth = TEXT_REPORT_WIDTH[service];
  // 학습진단은 요약이 없고 A4 시트(70rem)가 넓어 왼쪽 칸을 두지 않는다. 줄 정보는 머리글 한 줄에 이미 있다.
  const notes = service === "diagnosis" ? [] : buildNotes(data, title);
  const hasNotes = notes.length > 0;
  const headline = notes.find((note) => note.headline);
  // 112rem 이상에서 요약을 왼쪽 칸으로 옮기는 것은 글 리포트만이다. 설계된 문서는 학생 화면 폭을 가정한 자기 격자가 있어 본문이 좁아지면 밖으로 삐져나온다.
  const notesBeside = hasNotes && textWidth !== undefined;
  const halves =
    data?.service === "performance" || data?.service === "inquiry"
      ? { design: data.design !== null, result: data.evaluation !== null }
      : null;
  const half: ReportHalf =
    chosenHalf !== null && halves?.[chosenHalf]
      ? chosenHalf
      : halves?.result
        ? "result"
        : "design";

  // 대화상자 내용은 한 박자 늦게 붙으므로 본문 칸은 ref 객체가 아니라 상태로 받는다.
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const contents = useReportContents(body, scrollerRef);
  const showContents = contents.headings.length >= 2;
  const panelProps = halves
    ? {
        role: "tabpanel",
        id: "report-panel",
        "aria-labelledby": `report-tab-${half}`,
      }
    : {};

  // 쪽을 바꾸면 본문을 맨 위에서 다시 읽는다.
  // biome-ignore lint/correctness/useExhaustiveDependencies: half 가 바뀔 때만 맨 위로 되돌린다
  useEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [half]);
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
    const root = body?.querySelector<HTMLElement>(".fd-print-area");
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
        className={`coaching-report-viewer h-dvh max-w-none grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none p-0 select-none sm:h-[90vh] sm:max-w-[min(90rem,calc(100vw-4rem))] sm:rounded-2xl ${
          // 요약이 본문 옆 15rem 칸이 되면 본문이 좁아지므로 창을 그만큼 넓혀 1440 때의 본문 폭을 지킨다.
          notesBeside ? "min-[112rem]:max-w-[min(105rem,calc(100vw-4rem))]" : ""
        }`}
        onContextMenu={(e) => e.preventDefault()}
      >
        <style>{PRINT_RULE}</style>
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-line px-6 py-5">
          {/* break-keep 는 제목(break-words 와 같이 쓸 수 없다)과 줄 정보에 상속시킨다 */}
          <div className="flex min-w-0 flex-col gap-1 break-keep">
            <DialogTitle className="break-words text-app-section font-semibold text-ink-strong">
              {title}
            </DialogTitle>
            <p
              data-testid="report-meta"
              className="flex flex-wrap gap-x-3 text-app-label text-ink-sub"
            >
              <span>{SERVICE_NAMES.find(([key]) => key === service)?.[1]}</span>
              {row?.facts.map(
                (fact) =>
                  fact.value !== "" &&
                  !repeatsHeadline(fact, headline) && (
                    <span key={fact.label}>{fact.value}</span>
                  ),
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {halves && (
              <ReportTabs
                active={half}
                hasDesign={halves.design}
                hasResult={halves.result}
                onChange={setChosenHalf}
              />
            )}
            {showContents && (
              <ContentsMenu
                headings={contents.headings}
                activeIndex={contents.activeIndex}
                onJump={contents.jump}
              />
            )}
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
        <section
          ref={scrollerRef}
          aria-label="리포트 본문"
          className="min-h-0 overflow-y-auto px-6 py-6"
        >
          <div
            className={`mx-auto grid w-full gap-x-6 gap-y-5 ${
              notesBeside
                ? "min-[90rem]:grid-cols-[minmax(0,1fr)_14rem] min-[112rem]:grid-cols-[15rem_minmax(0,1fr)_14rem]"
                : service === "diagnosis"
                  ? "min-[90rem]:grid-cols-[minmax(0,1fr)_12rem] min-[90rem]:gap-x-4"
                  : "min-[90rem]:grid-cols-[minmax(0,1fr)_14rem]"
            }`}
          >
            <ReportNotes notes={notes} beside={notesBeside} />
            <div
              ref={setBody}
              {...panelProps}
              data-measure={textWidth ? "reading" : "document"}
              className={`relative flex min-w-0 flex-col gap-5 [&_[tabindex='-1']:focus]:outline-none ${
                notesBeside
                  ? "min-[90rem]:col-start-1 min-[112rem]:col-start-2"
                  : "min-[90rem]:col-start-1"
              } ${textWidth ?? "overflow-x-auto"}`}
            >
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
              {data?.service === "performance" &&
                half === "design" &&
                data.design && (
                  <PerformanceReportSurface>
                    <SectionedReportView
                      sections={getVisibleSections(data.design.sections)}
                    />
                  </PerformanceReportSurface>
                )}
              {data?.service === "performance" &&
                half === "result" &&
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
                )}
              {data?.service === "inquiry" &&
                half === "design" &&
                data.design && <DesignBody design={data.design} compact />}
              {data?.service === "inquiry" &&
                half === "result" &&
                data.evaluation && (
                  <EvaluationBody evaluation={data.evaluation} compact />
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
                  detail={{
                    timeZone: browserTimeZone(),
                    report: data.report,
                  }}
                />
              )}
              {data?.service === "selfeval" && (
                <SelfevalReportDocument
                  payload={data.report}
                  studentName={null}
                />
              )}
            </div>
            {showContents && (
              <ContentsRail
                headings={contents.headings}
                activeIndex={contents.activeIndex}
                onJump={contents.jump}
              />
            )}
          </div>
        </section>
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
          {WATERMARK_SPOTS.map((spot) => (
            <span
              key={spot}
              className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-app-label font-semibold text-ink-sub/9 -rotate-12 ${spot}`}
            >
              {mark}
            </span>
          ))}
        </div>
      </DialogContentBox>
    </Dialog>
  );
}
