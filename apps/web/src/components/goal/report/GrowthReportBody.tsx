import type { ReportPeriodOption } from "@winning/core/goal/report/aggregate.js";
import { formatGradeLabel } from "@winning/core/report/formatGradeLabel.js";
import { formatDate } from "@winning/core/time/format.js";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import GoalTabs from "@/components/goal/GoalTabs";
import AdmissionChanceCard from "@/components/goal/report/AdmissionChanceCard";
import ConditionListCard from "@/components/goal/report/ConditionListCard";
import ConditionTileCard from "@/components/goal/report/ConditionTileCard";
import CoreItemsCard from "@/components/goal/report/CoreItemsCard";
import DistractionCard from "@/components/goal/report/DistractionCard";
import ExpectedEffectCard from "@/components/goal/report/ExpectedEffectCard";
import GoalAchievementCard from "@/components/goal/report/GoalAchievementCard";
import { buildGoalReportFileName } from "@/components/goal/report/goalReportFileName";
import LearningTypeCard from "@/components/goal/report/LearningTypeCard";
import MentorCommentCard from "@/components/goal/report/MentorCommentCard";
import ReportHeroCard from "@/components/goal/report/ReportHeroCard";
import ReportSection from "@/components/goal/report/ReportSection";
import StrategyListCard from "@/components/goal/report/StrategyListCard";
import StudyTimeBarChartCard from "@/components/goal/report/StudyTimeBarChartCard";
import SubjectShareCard from "@/components/goal/report/SubjectShareCard";
import TimeSlotEfficiencyCard from "@/components/goal/report/TimeSlotEfficiencyCard";
import { formatCoverPeriod } from "@/components/report/formatCoverDate";
import ReportCoverPage from "@/components/report/ReportCoverPage";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { site } from "@/config/site";
import { trackEvent } from "@/lib/analytics";
import { buildPrintDocument } from "@/lib/report/buildPrintDocument";
import {
  downloadReportPdf,
  getReportAccessToken,
} from "@/lib/report/downloadReportPdf";
import { REPORT_PRINT_PAGE_BASE_STYLE } from "@/lib/report/printPageStyle";
import { shouldUseServerPdf } from "@/lib/report/shouldUseServerPdf";

// 자식 카드가 그대로 요구하는 shape 그대로 재사용한다(각 카드 .tsx의 Props 타입 참고) —
// apps/api/_routes/goal/report.js buildGrowthReport() 반환값이 이 모양과 이미 일치한다는 전제(임무 지시
// "mock 제거" 절)를 그대로 타입으로 옮긴다.
interface StatRow {
  label: string;
  value: number;
  unit?: string;
}
type CardTip = { variant?: string; text?: ReactNode } | null;
interface AdmissionRate {
  delta: { direction: "up" | "down"; value: string };
  rate: number;
}
interface AdmissionBlock {
  university: string;
  susi: AdmissionRate;
  jeongsi: AdmissionRate;
}

export interface GrowthReport {
  heading?: string;
  periodLabel?: string;
  periodOptions?: ReportPeriodOption[];
  activePeriod?: string;
  hero: {
    narrative?: string;
    kpis: Array<{ label: string; value: ReactNode }>;
  };
  overview: {
    label?: string;
    subLabel?: string;
    achievement: {
      title?: string;
      rows: Array<{ label: string; value: number; max?: number }>;
      weeks?: Array<{ label: string; min: number; upper: number }>;
    };
    studyTime: {
      title?: string;
      bars: Array<{ label: string; value: number }>;
      unit?: string;
    };
    condition: {
      title?: string;
      rows: Array<{ label: string; emoji?: ReactNode; value?: ReactNode }>;
    };
  };
  execution: {
    label?: string;
    subLabel?: string;
    subjectShare: {
      title?: string;
      empty?: boolean;
      emptyMessage?: ReactNode;
      rows?: StatRow[];
      tip?: CardTip;
    };
    timeSlot: { title?: string; rows: StatRow[]; tip?: CardTip };
    distraction: { title?: string; rows: StatRow[]; tip?: CardTip };
  };
  outcome: {
    label?: string;
    subLabel?: string;
    coreItems: { title?: string; rows: StatRow[]; tip?: CardTip };
    conditionTiles: {
      title?: string;
      tiles: Array<{
        emoji?: ReactNode;
        label: string;
        value?: ReactNode;
        avg?: ReactNode;
      }>;
      tip?: CardTip;
    };
    admission: { title?: string };
  };
  strategy?: {
    label?: string;
    subLabel?: string;
    learningType: { title?: string; badge?: string; body?: string };
    plan: {
      title?: ReactNode;
      rows: Array<{ label: string; value?: ReactNode }>;
    };
    expectedEffect: { title?: ReactNode; pills: string[]; caption?: ReactNode };
  } | null;
  mentorComment?: { writtenAt?: string; body?: ReactNode } | null;
  admission: { upper: AdmissionBlock; lower: AdmissionBlock };
}

interface GrowthReportBodyProps {
  period: "weekly" | "monthly";
  onPeriodChange: (period: "weekly" | "monthly") => void;
  report: GrowthReport;
  /** 로그인 학생 이름(자기 열람) 또는 자녀 이름(학부모 열람, ChildReport.tsx의
   * child.student_name). 자기 열람 경로(GrowthReport.tsx)는 이 리포트 조회 API에
   * 학생 이름이 내려오지 않아 생략한다 — 값이 없으면 표지에서 그 줄이 통째로 빠진다
   * (폴백 문구를 지어내지 않는다). */
  studentName?: string | null;
  /** 학생 프로필 학년 원본("고2" 등). 값이 없으면 표지에서 학년 칸이 빠진다. */
  studentGrade?: string | null;
  /** 지난 리포트 선택 목록(서버가 최신순으로 내려준다). 비어 있거나 없으면 select를 두지 않는다. */
  periodOptions?: ReportPeriodOption[] | undefined;
  /** 지금 보여 주는 리포트의 기간 키(주간 = 월요일 YMD, 월간 = YYYY-MM). */
  activePeriod?: string | undefined;
  onPeriodKeyChange?: ((key: string) => void) | undefined;
  /** 열람 전용(교사 콘솔). 주간 월간 탭과 PDF 저장 버튼을 두지 않고 달 선택만 남긴다. 기본은 학생과 학부모 화면 그대로다. */
  readOnly?: boolean;
}

function isReportPeriod(value: string): value is "weekly" | "monthly" {
  return value === "weekly" || value === "monthly";
}

const PERIOD_TABS = [
  { value: "weekly", label: "주간" },
  { value: "monthly", label: "월간" },
];

// 성장 리포트 본문(#33 주간 / #34 월간) — parent-view-spec.md §1-3/§4 원칙에 따라 셸과 완전히
// 분리된 재사용 컴포넌트다. 이번 범위는 학생 뷰(GoalAppLayout)만 이 컴포넌트를 감싸지만, 나중에
// 학부모 뷰 셸(GoalViewerLayout, parent-view-spec.md §2)이 동일한 `period`/`onPeriodChange`만
// 넘기면 그대로 재사용 가능하도록 이 파일 안에 `if (isParent)` 류의 뷰어 분기를 절대 두지 않는다.
//
// mock 제거(I단계 실배선) — 데이터는 더 이상 이 컴포넌트가 소유하지 않는다. fetch 훅은
// pages/goal/GrowthReport.jsx가 갖고, `report`는 apps/api/_routes/goal/report.js buildGrowthReport()가
// 만드는 그대로다(합격 가능성 변화 데이터도 report.admission으로 함께 온다 — 예전엔
// 옛 목업 두 파일(mockAdmissionChance/monthlyAdmissionChance)에서 따로 import했었다).
// 순수 프레젠테이션 컴포넌트로만 남긴다 — 데이터 유무 판단(빈 상태 등)은
// 전부 report 필드 자체(예: execution.subjectShare.empty)로 표현되고, 이 컴포넌트는
// 그 값을 그대로 자식에게 흘린다.
//
// 주간/월간 차이는 오직 데이터 단위뿐이다(요일 7 ↔ 주차 4, Row1 카드①의 확장 여부, Row4 존재
// 여부) — 컴포넌트 트리는 동일하게 두고 데이터로만 분기한다(작업 지시 준수).
//
// 헤더 구조(탭 → 타이틀 순, `GoalPageHeader` 미사용)는 학습방향 리포트(DirectionReportBody, 타이틀
// → 탭 순)와 다르다. 판정: 시안 자체가 다르다 — part-11.md #33 세로 구조표는 `1. 탭 y=106` →
// `2. 페이지 타이틀 y=271` 순으로 탭이 타이틀보다 위에 있는 반면, part-13.md #37은 `100 페이지
// 타이틀` → `216 탭` 순으로 반대다. 두 화면은 사이드바 메뉴도 서로 다른 항목(성장 리포트 ↔
// 학습방향 리포트)이라 시안 확인 결과 이 차이는 구현 버그가 아니라 원본 시안의 의도적 차이로
// 판단해 각자 자기 시안 순서를 그대로 유지한다(작업 지시 "시안이 서로 다르면 시안을 따르되 그
// 사실을 주석으로 남길 것" 적용 — 강제 통일하지 않음).
export default function GrowthReportBody({
  period,
  onPeriodChange,
  report,
  studentName,
  studentGrade,
  periodOptions,
  activePeriod,
  onPeriodKeyChange,
  readOnly = false,
}: GrowthReportBodyProps) {
  const { overview, execution, outcome, strategy, mentorComment, admission } =
    report;

  // PDF 저장(QA 행319) — 수행평가 리포트 모달과 같은 react-to-print(iframe 격리) 패턴을
  // 재사용한다(`ReportModalShell.tsx`). 이 페이지는 모달이 아니라 전체 페이지라 딤·포털이
  // 필요 없고, 인쇄 대상만 `contentRef`로 감싼다 — 탭/버튼 툴바는 그 밖에 두어 인쇄에서
  // 자연히 빠진다(사이드바는 애초에 이 컴포넌트의 형제 노드라 별도 처리가 필요 없다,
  // `GoalAppLayout.tsx`). 베이스 인쇄 스타일(`@page` 여백 + 색 보존)은 두 화면이 공유하는
  // `REPORT_PRINT_PAGE_BASE_STYLE`을 그대로 쓴다 — 모달 크롬 규칙이 없어 이 페이지는
  // 추가로 이어붙일 규칙도 없다(카드들은 전부 div 기반 CSS 바/게이지라 SVG/canvas 대체
  // 문제 자체가 없다).
  const contentRef = useRef<HTMLDivElement>(null);
  const reportFileName = buildGoalReportFileName({
    period,
    periodLabel: report.periodLabel,
  });
  const print = useReactToPrint({
    contentRef,
    pageStyle: REPORT_PRINT_PAGE_BASE_STYLE,
    documentTitle: reportFileName,
  });

  // 서버 PDF 경로(QA 2차 시트 행39·56) — 카카오톡 인앱 등에서는 react-to-print(iframe
  // 인쇄)가 무동작이라, apps/api/report-pdf.ts가 Content-Disposition: attachment로
  // 응답하는 경로로 대신 보낸다.
  const [isPreparingServerPdf, setIsPreparingServerPdf] = useState(false);
  const handlePdfButtonClick = () => {
    if (!shouldUseServerPdf(window.navigator.userAgent)) {
      print();
      trackEvent("report_export", { service: "goal", method: "print" });
      return;
    }
    if (!contentRef.current) return;
    // 폼 제출(최상위 내비게이션)은 완료 이벤트가 없어 고정 타이머로 버튼을 복구한다.
    setIsPreparingServerPdf(true);
    window.setTimeout(() => setIsPreparingServerPdf(false), 3000);

    const root = contentRef.current;
    void (async () => {
      const accessToken = await getReportAccessToken();
      if (!accessToken) return;
      const html = buildPrintDocument({
        root,
        title: reportFileName,
        extraCss: REPORT_PRINT_PAGE_BASE_STYLE,
      });
      downloadReportPdf({ html, filename: reportFileName, accessToken });
      trackEvent("report_export", { service: "goal", method: "pdf" });
    })();
  };

  return (
    <div className="max-w-goal-content break-keep px-4 pb-24 pt-perf-inset md:px-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {readOnly ? null : (
            <GoalTabs
              tabs={PERIOD_TABS}
              value={period}
              onChange={(value) => {
                if (isReportPeriod(value)) onPeriodChange(value);
              }}
              ariaLabel="리포트 기간"
              gap="0.5rem"
              variant="boxed"
            />
          )}
          {periodOptions && periodOptions.length > 0 ? (
            <NativeSelect
              aria-label="리포트 기간 선택"
              className="max-w-full"
              value={activePeriod ?? ""}
              onChange={(event) => onPeriodKeyChange?.(event.target.value)}
            >
              {/* 알림톡 링크 등으로 목록 밖 기간을 보고 있으면 그 기간을 그대로 보여 준다. */}
              {activePeriod &&
              !periodOptions.some((o) => o.value === activePeriod) ? (
                <NativeSelectOption value={activePeriod}>
                  {report.periodLabel}
                </NativeSelectOption>
              ) : null}
              {periodOptions.map((o) => (
                <NativeSelectOption key={o.value} value={o.value}>
                  {o.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : null}
        </div>
        {readOnly ? null : (
          <button
            type="button"
            onClick={handlePdfButtonClick}
            disabled={isPreparingServerPdf}
            className="flex h-9 shrink-0 items-center rounded-lg border border-line px-4 text-app-label font-semibold leading-[1.2] text-ink-strong transition-colors hover:bg-surface-04 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPreparingServerPdf ? "PDF 만드는 중…" : "PDF 저장"}
          </button>
        )}
      </div>

      <div ref={contentRef}>
        {/* 표지(QA 2차 시트 행37·51) — "화면 최상단"은 이 본문(contentRef) 영역의
            최상단으로 해석한다: 위 탭·PDF 버튼 툴바는 화면 제어용이라 인쇄 대상
            (contentRef) 밖에 있고, 표지는 인쇄 첫 페이지여야도 하므로 반드시
            contentRef 안이어야 한다. variant="flow"의 인쇄 전용 규칙
            (`FLOW_COVER_PRINT_RULE`)이 인쇄에서만 한 페이지를 채우고
            break-after:page로 다음 내용과 분리한다 — 화면에서는 리포트 본문 맨
            위 카드 하나로 보인다. */}
        {/* heading 없으면 표지를 렌더하지 않는다 — ReportCoverPage의 title은 필수
            <h1>이라, 빈 문자열 폴백을 넘기면 내용 없는 <h1>만 DOM에 남는다(데이터
            없으면 렌더 안 함 원칙). */}
        {report.heading ? (
          <ReportCoverPage
            kind={period === "monthly" ? "goalMonthly" : "goalWeekly"}
            title={`${site.brandName}\n${report.heading}`}
            infoItems={[
              { label: "학생명", value: studentName },
              { label: "학년", value: formatGradeLabel(studentGrade) },
              {
                label: "기간",
                value: formatCoverPeriod(report.periodLabel),
                compact: true,
              },
            ]}
          />
        ) : null}

        <div className="mt-6 flex flex-wrap items-baseline gap-3">
          {/* 30px — 타입 스케일 밖 값(app-title 1.75rem보다 큼), 디자인 결정 대기 중 */}
          {report.heading ? (
            <h1 className="text-[1.875rem] font-bold leading-[1.4] text-ink-strong">
              {report.heading}
            </h1>
          ) : null}
          <span className="text-app-body font-medium leading-[1.4] text-ink-sub">
            {report.periodLabel}
          </span>
        </div>

        <div className="mt-6">
          <ReportHeroCard
            narrative={report.hero.narrative}
            kpis={report.hero.kpis}
          />
        </div>

        <div className="mt-10 flex flex-col gap-10">
          <ReportSection label={overview.label} subLabel={overview.subLabel}>
            {/* Row1 — 비균등 3열. 시안 실측 372/720/196을 그대로 고정폭 쓰지 않고 가운데 칸을
              fr로 흘려보내 콘텐츠 우측 끝까지 재배분한다(결함8: 월간 Row1 우측 끝 1414 미정렬 수정). */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[23.25rem_1fr_12.25rem]">
              <GoalAchievementCard
                title={overview.achievement.title}
                variant={period}
                rows={overview.achievement.rows}
                weeks={overview.achievement.weeks}
              />
              <StudyTimeBarChartCard
                title={overview.studyTime.title}
                bars={overview.studyTime.bars}
                unit={overview.studyTime.unit}
              />
              <ConditionListCard
                title={overview.condition.title}
                rows={overview.condition.rows}
              />
            </div>
          </ReportSection>

          <ReportSection label={execution.label} subLabel={execution.subLabel}>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <SubjectShareCard {...execution.subjectShare} />
              <TimeSlotEfficiencyCard
                title={execution.timeSlot.title}
                rows={execution.timeSlot.rows}
                tip={execution.timeSlot.tip}
              />
              <DistractionCard
                title={execution.distraction.title}
                rows={execution.distraction.rows}
                tip={execution.distraction.tip}
              />
            </div>
          </ReportSection>

          <ReportSection label={outcome.label} subLabel={outcome.subLabel}>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <CoreItemsCard
                title={outcome.coreItems.title}
                rows={outcome.coreItems.rows}
                tip={outcome.coreItems.tip}
              />
              <ConditionTileCard
                title={outcome.conditionTiles.title}
                tiles={outcome.conditionTiles.tiles}
                tip={outcome.conditionTiles.tip}
              />
              <AdmissionChanceCard
                title={outcome.admission.title}
                data={admission}
              />
            </div>
          </ReportSection>

          {period === "monthly" && strategy && (
            <ReportSection label={strategy.label} subLabel={strategy.subLabel}>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[15rem_1fr_27rem]">
                <LearningTypeCard {...strategy.learningType} />
                <StrategyListCard {...strategy.plan} />
                <ExpectedEffectCard {...strategy.expectedEffect} />
              </div>
            </ReportSection>
          )}
        </div>

        {/* 멘토가 이 기간에 아직 코멘트를 쓰지 않았으면(goal_mentor_comments 행 없음) 카드
            자체를 렌더하지 않는다(데이터 없으면 렌더 안 함 원칙 — 코멘트 행 없으면
            멘토 카드 자체 미렌더). */}
        {mentorComment && (
          <div className="mt-10">
            <MentorCommentCard
              dateLabel={
                mentorComment.writtenAt
                  ? formatDate(mentorComment.writtenAt)
                  : undefined
              }
              body={mentorComment.body}
            />
          </div>
        )}
      </div>
    </div>
  );
}
