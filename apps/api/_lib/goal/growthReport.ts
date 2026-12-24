// 성장 리포트(주간/월간) 조립. GET /api/goal/report 와 콘솔 코칭 리포트(월간)가 같은 본문을 쓴다.
// 집계 산술은 packages/core/goal/report/aggregate.ts, 자연어 슬롯은 insights.ts 에 있고 여기는 조회와 조립만 한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  bucketTimeSlots,
  buildMonthlyWeeks,
  buildWeeklyStudyTimeBars,
  computeAchievementRate,
  computeAdmissionDelta,
  computeCohortPercentile,
  computeCompletionScore,
  computeConditionBreakdown,
  computeCoreItems,
  computeDistraction,
  computeEffectiveWindow,
  computeStudyHours,
  computeSubjectShare,
  listReportPeriodOptions,
  type MonthlyWeekBar,
  resolveMonthlyPeriod,
  resolveWeeklyPeriod,
  sumHoursByProfile,
  summarizePlanTaskCompletion,
  toNum,
} from "@winning/core/goal/report/aggregate.js";
import {
  buildConditionTip,
  buildCoreItemsTip,
  buildDistractionTip,
  buildHeroNarrative,
  buildMonthlyExpectedEffect,
  buildMonthlyLearningType,
  buildMonthlyStrategy,
  buildSubjectShareTip,
  buildTimeSlotTip,
} from "@winning/core/goal/report/insights.js";
import { addDaysYmd, dayStartUtc, ymdIn } from "@winning/core/time/day.js";
import {
  fetchActiveCohortProfileIds,
  fetchDailyRecordsForProfilesInRange,
  fetchEarliestProbabilityLog,
  fetchMentorComment,
  fetchPlanTasksInRange,
  fetchProbabilityLogAtOrBefore,
  fetchRecordsInRange,
  fetchTimerSessionsInRange,
} from "#api/_lib/goal/repo.js";
import type { ReportStudent } from "#api/_lib/goal/types.js";

type GrowthReportType = "weekly" | "monthly";

interface GrowthReportArgs {
  supabaseAdmin: SupabaseClient;
  profileId: string;
  student: ReportStudent;
  type: GrowthReportType;
  periodParam: string | undefined;
  nowYmd: string;
  timeZone: string;
}

interface PeriodOptionsArgs {
  type: GrowthReportType;
  student: ReportStudent;
  nowYmd: string;
  timeZone: string;
}

function formatHoursMinutesLabel(hoursFloat: number) {
  const totalMinutes = Math.round(hoursFloat * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h <= 0) return `${m}분`;
  if (m <= 0) return `${h}시간`;
  return `${h}시간${m}분`;
}

// ---------------------------------------------------------------------------
// 성장 리포트(주간/월간)
// ---------------------------------------------------------------------------

/** 기간(현지 YMD, 양끝 포함)을 확률 스냅샷 조회용 UTC 경계 [현지 시작, 다음 현지 시작)로 바꾼다. */
export function snapshotBounds(
  period: { start: string; end: string },
  timeZone: string,
): { startIso: string; endExclusiveIso: string } {
  return {
    startIso: dayStartUtc(period.start, timeZone),
    endExclusiveIso: dayStartUtc(addDaysYmd(period.end, 1), timeZone),
  };
}

/** 기간의 처음 순간부터 마지막 밀리초까지. 학부모 판정에 넘기는 자료 구간이다. */
export function periodSpan(
  period: { start: string; end: string },
  timeZone: string,
): { from: string; to: string } {
  const { startIso, endExclusiveIso } = snapshotBounds(period, timeZone);
  return {
    from: startIso,
    to: new Date(new Date(endExclusiveIso).getTime() - 1).toISOString(),
  };
}

/** 지난 리포트 선택 목록(최신순). 학생 화면과 콘솔 열람이 같은 목록을 쓴다. */
export function reportPeriodOptions({
  type,
  student,
  nowYmd,
  timeZone,
}: PeriodOptionsArgs) {
  return listReportPeriodOptions(
    type,
    student.actual_start_date ||
      ymdIn(new Date(student.onboarded_at), timeZone),
    nowYmd,
  );
}

export async function buildGrowthReport({
  supabaseAdmin,
  profileId,
  student,
  type,
  periodParam,
  nowYmd,
  timeZone,
}: GrowthReportArgs) {
  const period =
    type === "monthly"
      ? resolveMonthlyPeriod(periodParam, nowYmd)
      : resolveWeeklyPeriod(periodParam, nowYmd);

  const effectiveWindow = computeEffectiveWindow({
    periodStart: period.start,
    periodEnd: period.end,
    actualStartDate: student.actual_start_date,
    nowYmd,
  });

  // 합격 가능성 변화는 기간 시작 이전 최신 스냅샷과 기간 끝까지 최신 스냅샷의 차다.
  // 스냅샷 조회는 lte 라서 끝 경계는 다음 현지 시작 1ms 전으로 둔다(반열린 구간).
  // 경계는 기간과 시간대로 정해져 다른 읽기를 기다릴 필요가 없다.
  const { from: startBoundaryIso, to: endBoundaryIso } = periodSpan(
    period,
    timeZone,
  );

  const [
    records,
    sessions,
    planTasks,
    cohortProfileIds,
    mentorComment,
    startLogAtOrBefore,
    endLogAtOrBefore,
  ] = await Promise.all([
    fetchRecordsInRange(supabaseAdmin, profileId, period.start, period.end),
    fetchTimerSessionsInRange(
      supabaseAdmin,
      profileId,
      period.start,
      period.end,
    ),
    fetchPlanTasksInRange(supabaseAdmin, profileId, period.start, period.end),
    fetchActiveCohortProfileIds(
      supabaseAdmin,
      student.ideal_university,
      student.ideal_department,
    ),
    fetchMentorComment(supabaseAdmin, profileId, type, period.periodKey),
    fetchProbabilityLogAtOrBefore(supabaseAdmin, profileId, startBoundaryIso),
    fetchProbabilityLogAtOrBefore(supabaseAdmin, profileId, endBoundaryIso),
  ]);

  const totalStudyHours = computeStudyHours(records);
  const { idealRate, minRate, minTargetHours } = computeAchievementRate({
    totalStudyHours,
    student,
    effectiveWindow,
  });

  // "기록 제출일수", 순공 시간이 실제로 기록된 날(카드-only로 0시간만 찍힌 날은 세지 않는다).
  // toNum은 null을 돌려줄 수 있다, null > 0은 JS에서 false(0으로 강제 변환)와 동일하므로
  // ?? 0은 동작을 바꾸지 않고 타입만 좁힌다.
  const recordDays = records.filter(
    (r) => (toNum(r.study_hours) ?? 0) > 0,
  ).length;
  // status가 단일 원본(QA 행305), done 컬럼은 하위 호환 파생값이라 여기서는
  // 읽지 않는다. summarizePlanTaskCompletion이 status 없는/알 수 없는 값을
  // pending으로 방어한다.
  const planTaskSummary = summarizePlanTaskCompletion(planTasks);
  const doneTasks = planTaskSummary.done;
  const totalTasks = planTaskSummary.total;
  const completionScore = computeCompletionScore({
    idealRate,
    recordDays,
    elapsedDays: effectiveWindow.elapsedDays,
    doneTasks,
    totalTasks,
  });

  // D4, 목표군 내 위치. 본인 값은 이미 computeStudyHours로 구했으니 코호트 조회 결과에서
  // 덮어써 이중 집계 오차를 없앤다. 코호트 조회에 잡히지 않은(그 기간 기록이 0건인) 학생은
  // sumHoursByProfile 결과에 아예 나타나지 않으므로 0시간으로 채워 넣는다.
  // 처음 스냅샷 읽기는 기간 이전 스냅샷이 없을 때만 필요하고 코호트 기록 읽기와 서로 기다릴 필요가 없다.
  const [cohortRecords, startLog] = await Promise.all([
    fetchDailyRecordsForProfilesInRange(
      supabaseAdmin,
      cohortProfileIds,
      period.start,
      period.end,
    ),
    startLogAtOrBefore ?? fetchEarliestProbabilityLog(supabaseAdmin, profileId),
  ]);
  const cohortHoursMap = new Map(
    sumHoursByProfile(cohortRecords).map((x) => [x.profileId, x.hours]),
  );
  const cohortHours = cohortProfileIds.map((pid) => ({
    profileId: pid,
    hours: pid === profileId ? totalStudyHours : cohortHoursMap.get(pid) || 0,
  }));
  const cohortPercentile = computeCohortPercentile(profileId, cohortHours);

  const conditionBreakdown = computeConditionBreakdown(records);
  const subjectShare = computeSubjectShare(sessions);
  const timeSlotBuckets = bucketTimeSlots(sessions, timeZone);
  const distraction = computeDistraction(records);
  const coreItems = computeCoreItems(records);

  const endLog = endLogAtOrBefore ?? startLog;

  const admissionArgs = {
    targets: {
      ideal: {
        university: student.ideal_university,
        department: student.ideal_department,
      },
      min: {
        university: student.min_university,
        department: student.min_department,
      },
    },
    startLog,
    endLog,
  };
  const admission = computeAdmissionDelta(admissionArgs);

  const heroNarrative = buildHeroNarrative({
    period: type,
    totalStudyHours,
    idealRate,
    minRate,
    completionScore,
    recordDays,
    elapsedDays: effectiveWindow.elapsedDays,
    periodStart: period.start,
    periodEnd: period.end,
    nowYmd,
  });

  const positionKpi = cohortPercentile.insufficientSample
    ? "표본 부족"
    : `상위 ${cohortPercentile.topPercent}%`;

  const kpis = [
    {
      label:
        type === "monthly"
          ? `${Number(period.periodKey.slice(5, 7))}월 공부 시간`
          : "이번 주 공부 시간",
      value: formatHoursMinutesLabel(totalStudyHours),
    },
    { label: "이상 목표 달성률", value: `${idealRate}%` },
    { label: "최소 목표 달성률", value: `${minRate}%` },
    {
      label: type === "monthly" ? "월간 완성도" : "주간 완성도",
      value: `${completionScore}점`,
    },
    { label: "목표군 내 위치", value: positionKpi },
  ];

  const achievementRows = [
    { label: "이상 목표", value: idealRate, max: 100 },
    { label: "최소 목표", value: minRate, max: 100 },
  ];

  // aggregate.js(범위 밖) 반환 타입 미정, biome noImplicitAnyLet 회피용 최소 타입.
  let studyTimeBars: unknown[];
  let monthlyWeeks: MonthlyWeekBar[] = [];
  if (type === "monthly") {
    monthlyWeeks = buildMonthlyWeeks({
      records,
      student,
      monthStart: period.start,
      monthEnd: period.end,
      nowYmd,
    });
    studyTimeBars = monthlyWeeks.map((w) => ({
      label: w.label,
      value: w.hours,
    }));
  } else {
    studyTimeBars = buildWeeklyStudyTimeBars(records, period.start);
  }

  // monthly에서만 뒤이어 strategy 키를 추가한다(아래), 조건부 확장 shape이라
  // 넓은 인덱스 타입으로 선언한다(응답은 res.json 으로 그대로 나가고 이 함수
  // 내부에서 report.xxx로 재조회하지 않는다).
  const report: Record<string, unknown> & { activePeriod: string } = {
    period: type,
    heading: type === "monthly" ? "월간 성장 리포트" : "주간 성장 리포트",
    periodLabel: period.periodLabel,
    // 지난 리포트 선택용. 시작일은 actual_start_date, 없으면 onboarded_at 의 학생 현지 날짜다.
    periodOptions: reportPeriodOptions({ type, student, nowYmd, timeZone }),
    activePeriod: period.periodKey,
    hero: { narrative: heroNarrative, kpis },
    overview: {
      label: "한눈에 보기",
      subLabel:
        type === "monthly"
          ? "이번 달 목표\u30fb공부량\u30fb컨디션"
          : "이번 주 목표\u30fb공부량\u30fb컨디션",
      achievement: {
        title:
          type === "monthly"
            ? "이번 달 목표 달성 현황"
            : "이번 주 목표 달성 현황",
        rows: achievementRows,
        weeks:
          type === "monthly"
            ? monthlyWeeks.map((w) => ({
                label: w.weekLabel,
                min: w.minRate,
                upper: w.idealRate,
              }))
            : undefined,
      },
      studyTime: {
        title: type === "monthly" ? "주차별 공부 시간" : "요일별 공부 시간",
        unit: "h",
        bars: studyTimeBars,
      },
      condition: {
        title: type === "monthly" ? "이번 달 컨디션" : "이번 주 컨디션",
        rows: conditionBreakdown.listRows,
      },
    },
    execution: {
      label: "실행 분석",
      subLabel: "계획을 어떻게 지켰는지",
      // 행305, 대시보드 오늘의 계획 ✓/✕가 이제 done/fail을 구분해 저장하므로
      // (goal_plan_tasks.status) 주간/월간 리포트에도 달성/미달성/미기록
      // 3종 집계를 함께 실어 보낸다.
      planCompletion: {
        title: type === "monthly" ? "이번 달 계획 이행" : "이번 주 계획 이행",
        rows: [
          { label: "달성", value: planTaskSummary.done },
          { label: "미달성", value: planTaskSummary.fail },
          { label: "미기록", value: planTaskSummary.pending },
        ],
        total: planTaskSummary.total,
      },
      subjectShare: {
        title: "과목별 학습 비중",
        empty: subjectShare.empty,
        emptyMessage: "타이머 과목 데이터가 아직 충분히 누적되지 않았습니다.",
        rows: subjectShare.rows,
        tip: buildSubjectShareTip(subjectShare),
      },
      timeSlot: {
        title: "시간대별 학습 효율",
        rows: timeSlotBuckets,
        tip: buildTimeSlotTip(timeSlotBuckets),
      },
      distraction: {
        title: "학습 방해요인 분석",
        rows: distraction,
        tip: buildDistractionTip(distraction),
      },
    },
    outcome: {
      label: "성과의 변화",
      subLabel: "무엇을 끝냈고, 목표에 얼마나 가까워졌는지",
      coreItems: {
        title: "완료한 핵심 학습 항목",
        rows: coreItems,
        tip: buildCoreItemsTip(coreItems),
      },
      conditionTiles: {
        title: "컨디션별 학습량",
        tiles: conditionBreakdown.tiles,
        tip: buildConditionTip(conditionBreakdown.tiles),
      },
      admission: { title: "합격 가능성 변화" },
    },
    admission,
    mentorComment: mentorComment
      ? {
          title: "멘토 코멘트",
          // 표시 문자열은 클라이언트가 브라우저 시간대로 만든다.
          writtenAt: new Date(mentorComment.written_at).toISOString(),
          body: mentorComment.body,
        }
      : null,
  };

  if (type === "monthly") {
    const bestWeek =
      monthlyWeeks.length > 0
        ? monthlyWeeks.reduce((a, b) => (b.minRate > a.minRate ? b : a))
        : null;
    const learningType = buildMonthlyLearningType({
      idealRate,
      minRate,
      recordDays,
      elapsedDays: effectiveWindow.elapsedDays,
      bestWeek,
    });
    report.strategy = {
      label: "다음 달 전략",
      subLabel: "지금 유형에서 무엇부터 바꿀지",
      learningType: { title: "이번 달 학습 유형 진단", ...learningType },
      plan: {
        title: "다음 달 관리 전략",
        rows: buildMonthlyStrategy({
          distraction,
          weeks: monthlyWeeks,
          minTargetHours,
        }),
      },
      expectedEffect: {
        title: "기대 효과",
        ...buildMonthlyExpectedEffect({ subjectShare, idealRate }),
      },
    };
  }

  return report;
}
