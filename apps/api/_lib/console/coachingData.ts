// 코칭 판정 엔진에 넣을 자료를 서비스별 테이블에서 읽는다(W9). 서비스를 쓰지 않으면 그 자료는 null,
// 자료 출처가 없는 지표(내신과 모의고사 변화 등)는 읽지 않고 비워 둔다(결정 4).
// 최근 접속은 profiles.last_seen_at(session-check 가 적는다)에서 읽고, 보는 사람 시간대의 날짜 차이로 센다(결정 105).
// 목표 기록의 주간 창은 학생의 시간대(profiles.time_zone) 하루로 묶는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import { diffDaysYMD } from "@winning/core/goal/calc/index.js";
import { middleScoreToFive } from "@winning/core/goal/calc/middleScoreToFive.js";
import { deriveGradeSystem } from "@winning/core/goal/report/aggregate.js";
import { ymdIn } from "@winning/core/time/day.js";
import { isRecord } from "@winning/shared/common/isRecord.js";
import {
  mockChangeScore,
  naesinChangeScore,
} from "#api/_lib/console/coaching.js";
import { reportAreas, v3ScoresOf } from "#api/_lib/console/diagnosisStatus.js";
import { diagnosisViewOf } from "#api/_lib/console/diagnosisView.js";
import { readAll } from "#api/_lib/console/directory.js";
import {
  buildGoalDays,
  summarizeGoalWeek,
  weekWindows,
} from "#api/_lib/console/goalRate.js";
import { type Target, target } from "#api/_lib/console/goalStatus.js";
import {
  INQUIRY_STEPS,
  SELFEVAL_STEPS,
  selfevalFinished,
} from "#api/_lib/console/sessionStatus.js";
import type {
  AreaScores,
  CoachingMetrics,
  DiagnosisAreas,
  DiagnosisTrend,
  GoalDay,
  GoalRecord,
  GoalSchedule,
  GradeCurve,
  GrowthAxisKey,
  GrowthAxisState,
  ServiceKey,
  TopicFit,
} from "#api/_lib/console/types.js";

interface ScoreRecord {
  value: number;
  unit?: unknown;
}

type GoalStudentColumns = Pick<
  Tables<"goal_students">,
  | "ideal_university"
  | "ideal_department"
  | "min_university"
  | "min_department"
  | "study_schedule"
  | "grade"
  | "naesin_scores"
  | "mock_exam_scores"
>;

type GrowthReportColumns = Pick<
  Tables<"growth_reports">,
  "created_at" | "axis_scores" | "sections" | "narrative_theme"
>;

type InquirySessionColumns = Pick<
  Tables<"inquiry_sessions">,
  | "updated_at"
  | "current_step"
  | "status"
  | "selected_topic_id"
  | "latest_evaluation_id"
>;

interface DailyRecord extends GoalRecord {
  reasons?: unknown;
}

export interface DiagnosisMeta {
  schoolType: string | null;
  gpa: string | null;
  gradeTrend: string | null;
  diagnosedAt: string | null;
}

export interface CoachingData {
  performanceTasks: {
    id: string;
    title: string | null;
    subject: string | null;
    done: boolean;
    score: number | null;
  }[];
  goalFacts: import("#api/_lib/console/coachingText.js").GoalFacts | null;
  pendingPerformance: { title: string | null; subject: string | null }[];
  inquiryTopic: string | null;
  /** 최신 바로 앞 학습진단(diagnosed_at 순)의 영역 점수. 없거나 읽을 수 없으면 null. */
  diagnosisPrevious: AreaScores | null;
  /** 최신 학습진단의 영역 점수(버전 태그). v3 는 metrics.diagnosis 가 아니라 여기에 있다. */
  diagnosisAreas: DiagnosisAreas | null;
  /** 최신 바로 앞 학습진단의 영역 점수. 최신과 버전이 같을 때만 담는다. */
  diagnosisPreviousAreas: DiagnosisAreas | null;
  /** 최신 학습진단 리포트의 학교 유형, 평균 내신, 성적 흐름, 진단일. */
  diagnosisMeta: DiagnosisMeta | null;
  /** 가장 최근에 고친 탐구 세션의 콘솔 단계(6단계 이름). 세션이 없으면 null. */
  inquiryStage: { step: number; name: string; completed: boolean } | null;
  /** 가장 최근에 고친 자기평가 세션의 다음 단계. 세션이 없으면 null. */
  selfevalStage: { step: number; name: string; finished: boolean } | null;
  growthKeywords: string[];
  grade: string | null;
  /** profiles.last_seen_at 그대로(ISO). 기록이 없으면 null. */
  lastSeenAt: string | null;
  metrics: CoachingMetrics;
  targets: { ideal: Target | null; min: Target | null } | null;
}

const AREA_BY_LABEL: Record<string, keyof AreaScores> = {
  "목표 설정": "GOAL",
  "계획 설계": "PLAN",
  "실행 지속": "EXEC",
  "시간 관리": "TIME",
  "학습 피드백": "FEEDBACK",
  "학습 안정": "STABILITY",
  "교과 관리": "SUBJECT",
  "수행 대응": "PERFORM",
  "탐구 심화": "INQUIRY",
  "활동 연계": "ACTIVITY",
  "기록 정리": "RECORD",
  "입시 전략": "STRATEGY",
};

const TREND_BY_CODE: Record<string, DiagnosisTrend> = {
  UP_MOST: "up",
  UP_PART: "up",
  FLAT: "flat",
  VOLATILE: "flat",
  DOWN_PART: "partial_down",
};

const FIT_BY_LABEL: Record<string, TopicFit> = {
  맞음: "fit",
  보통: "normal",
  어긋남: "off",
};

const toNumber = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const lastBy = <T>(rows: T[], key: (row: T) => string): T | undefined =>
  rows.reduce<T | undefined>(
    (best, row) => (best === undefined || key(row) > key(best) ? row : best),
    undefined,
  );

function diagnosisFrom(
  report: { payload: unknown; snapshot: unknown } | undefined,
): CoachingMetrics["diagnosis"] {
  if (!report || !isRecord(report.payload)) return null;
  const areas: Partial<AreaScores> = {};
  const { page1, page2 } = reportAreas(report.payload);
  for (const entry of [...page1, ...page2]) {
    const code = AREA_BY_LABEL[entry.name];
    if (code) areas[code] = entry.score;
  }
  if (Object.keys(AREA_BY_LABEL).length !== Object.keys(areas).length)
    return null;
  const code = isRecord(report.snapshot) ? report.snapshot.gradeTrend : null;
  return {
    areas: areas as AreaScores,
    trend: typeof code === "string" ? (TREND_BY_CODE[code] ?? null) : null,
  };
}

/** 버전 태그가 붙은 영역 점수. v3 는 payload.scores 를 코드 키로 읽고, 그 밖은 v2 라벨로 읽는다. */
function areaSetFrom(
  report: { payload: unknown; snapshot: unknown } | undefined,
): DiagnosisAreas | null {
  if (!report) return null;
  const scores = v3ScoresOf(report.payload);
  if (scores) return { version: "v3", scores };
  const v2 = diagnosisFrom(report);
  return v2 ? { version: "v2", areas: v2.areas } : null;
}

/** 리포트 payload.student 의 문자열. 비었거나 "미입력"이면 null. */
function diagnosisMetaFrom(
  report: { payload: unknown } | undefined,
): DiagnosisMeta | null {
  if (!report || !isRecord(report.payload)) return null;
  const student = isRecord(report.payload.student)
    ? report.payload.student
    : {};
  const text = (key: string) => {
    const v = student[key];
    return typeof v === "string" && v !== "" && v !== "미입력" ? v : null;
  };
  return {
    schoolType: text("schoolType"),
    gpa: text("gpa"),
    gradeTrend: text("gradeTrend"),
    diagnosedAt: text("diagnosedAt"),
  };
}

function growthFrom(
  report: { axis_scores: unknown; sections: unknown } | undefined,
): CoachingMetrics["growth"] {
  if (!report) return null;
  const axes: Record<GrowthAxisKey, GrowthAxisState | null> = {
    A: null,
    B: null,
    C: null,
    D: null,
    E: null,
  };
  if (Array.isArray(report.axis_scores)) {
    for (const e of report.axis_scores) {
      if (!isRecord(e) || !(typeof e.axis === "string" && e.axis in axes))
        continue;
      if (
        e.verdict !== "confirmed" &&
        e.verdict !== "caution" &&
        e.verdict !== "none"
      )
        continue;
      axes[e.axis as GrowthAxisKey] = {
        verdict: e.verdict,
        count: toNumber(e.count),
        required: toNumber(e.required),
        ...(e.optional === true ? { optional: true } : {}),
      };
    }
  }
  const item = Array.isArray(report.sections)
    ? report.sections.find(
        (s) => isRecord(s) && s.id === "1-12" && s.status === "ok",
      )
    : undefined;
  const verdict =
    isRecord(item) && isRecord(item.body) ? item.body.verdict : null;
  const curve =
    verdict === "rising" ||
    verdict === "flat" ||
    verdict === "falling" ||
    verdict === "not_judgeable"
      ? (verdict as GradeCurve)
      : null;
  return { axes, curve };
}

/** 최근 목표일부터 거꾸로 이어진 최소 목표 충족일 수. */
function streakOf(days: GoalDay[]): number {
  let streak = 0;
  for (const d of days.filter((x) => x.weekday !== "sun" && x.ideal > 0)) {
    if (d.actual < d.min) break;
    streak += 1;
  }
  return streak;
}

function avgActual(days: GoalDay[]): number | null {
  const set = days.filter((d) => d.weekday !== "sun" && d.ideal > 0);
  return set.length ? set.reduce((s, d) => s + d.actual, 0) / set.length : null;
}

/** 성적 기록(records 배열)에서 직전과 최신 기록을 읽어 변화 점수로 바꾼다. 둘 미만이면 null. */
function changeOf(
  scores: unknown,
  toScore: (previous: ScoreRecord, current: ScoreRecord) => number | null,
): number | null {
  const list =
    isRecord(scores) && Array.isArray(scores.records) ? scores.records : [];
  const records = list
    .filter(
      (r) => isRecord(r) && r.none !== true && typeof r.value === "number",
    )
    .sort((a, b) =>
      String(a.examDate ?? a.enteredAt ?? a.recordedAt ?? "").localeCompare(
        String(b.examDate ?? b.enteredAt ?? b.recordedAt ?? ""),
      ),
    ) as ScoreRecord[];
  if (records.length < 2) return null;
  return toScore(
    records[records.length - 2] as ScoreRecord,
    records[records.length - 1] as ScoreRecord,
  );
}

/**
 * 내신 변화. 원점수 두 개는 새 표로 바꾼 5등급 값에 5등급제 규칙을 쓴다.
 * 한쪽만 원점수면 단위가 달라 값을 내지 않는다. 단위가 없는 기록은 등급이다.
 */
function naesinRecordChange(
  previous: ScoreRecord,
  current: ScoreRecord,
  system: 5 | 9,
): number | null {
  const isRaw = current.unit === "raw";
  if ((previous.unit === "raw") !== isRaw) return null;
  if (!isRaw) {
    return naesinChangeScore(previous.value, current.value, system);
  }
  const before = middleScoreToFive(previous.value);
  const after = middleScoreToFive(current.value);
  return before === null || after === null
    ? null
    : naesinChangeScore(before, after, 5);
}

function topicTitle(detail: unknown): string | null {
  return isRecord(detail) && typeof detail.title === "string"
    ? detail.title
    : null;
}

function narrativeKeywords(
  reports: { created_at: string; narrative_theme?: string | null }[],
): string[] {
  const latest = lastBy(reports, (r) => r.created_at);
  return latest?.narrative_theme ? [latest.narrative_theme] : [];
}

function inquiryStageOf(session: { current_step: number; status: string }) {
  const last = INQUIRY_STEPS.length;
  const completed = session.status === "completed";
  const step = Math.min(Math.max(session.current_step, 1), last);
  return {
    step,
    name: INQUIRY_STEPS[(completed ? last : step) - 1] ?? "",
    completed,
  };
}

/**
 * 가장 최근 자기평가 세션에서 아직 하지 않은 첫 단계(W8 탭과 같은 계산, sessionStatus.ts selfevalFinished).
 * finished 는 더 진행할 단계가 없다는 뜻이다(마지막 단계에 있거나 완료).
 */
function selfevalStageOf(session: { current_step: number; status: string }) {
  const last = SELFEVAL_STEPS.length;
  const step = Math.min(Math.max(session.current_step, 0), last);
  const done = selfevalFinished(step);
  return {
    step,
    name: SELFEVAL_STEPS[Math.min(done, last - 1)] ?? "",
    finished: session.status === "completed" || done >= last - 1,
  };
}

/** 조건이 거짓이면 읽지 않고 빈 목록을 돌려준다. 읽기 여럿을 Promise.all 로 함께 시작할 때 쓴다. */
const readIf = <T>(
  condition: unknown,
  read: () => Promise<T[]>,
): Promise<T[]> => (condition ? read() : Promise.resolve([]));

/** 학생 한 명의 서비스별 자료. used 는 서비스 이용 여부(serviceUsage)다. */
export async function loadCoachingData(
  admin: SupabaseClient,
  studentId: string,
  used: ServiceKey[],
  /** 보는 사람의 시간대. 마지막 접속 후 일수를 이 시간대의 달력 날짜로 센다. */
  viewerZone: string,
  now = new Date(),
): Promise<CoachingData> {
  const uses = (key: ServiceKey) => used.includes(key);

  const [
    diagnosis,
    goalStudent,
    records,
    growth,
    perf,
    inquiry,
    selfeval,
    seenRows,
    selfevalSessions,
    goalState,
  ] = await Promise.all([
    uses("diagnosis")
      ? readAll<{
          diagnosed_at: string;
          payload: unknown;
          snapshot: unknown;
        }>(
          admin,
          "diagnosis_reports",
          "diagnosed_at, payload, snapshot",
          (q) => q.eq("profile_id", studentId),
          "attempt_id",
        )
      : [],
    uses("goal")
      ? readAll<GoalStudentColumns>(
          admin,
          "goal_students",
          "ideal_university, ideal_department, min_university, min_department, study_schedule, grade, naesin_scores, mock_exam_scores",
          (q) => q.eq("profile_id", studentId),
          "profile_id",
        )
      : [],
    uses("goal")
      ? readAll<DailyRecord>(
          admin,
          "goal_daily_records",
          "record_date, target_ideal_hours, target_min_hours, study_hours, reasons",
          (q) => q.eq("profile_id", studentId),
        )
      : ([] as DailyRecord[]),
    uses("growth")
      ? readAll<GrowthReportColumns>(
          admin,
          "growth_reports",
          "created_at, axis_scores, sections, narrative_theme",
          (q) => q.eq("profile_id", studentId).eq("status", "completed"),
        )
      : [],
    uses("performance")
      ? readAll<{
          id: string;
          selected_topic_id: string | null;
          subject: string | null;
        }>(
          admin,
          "performance_sessions",
          "id, selected_topic_id, subject",
          (q) => q.eq("profile_id", studentId),
        )
      : ([] as {
          id: string;
          selected_topic_id: string | null;
          subject: string | null;
        }[]),
    uses("inquiry")
      ? readAll<InquirySessionColumns>(
          admin,
          "inquiry_sessions",
          "updated_at, current_step, status, selected_topic_id, latest_evaluation_id",
          (q) => q.eq("profile_id", studentId),
        )
      : [],
    uses("selfeval")
      ? readAll<{ created_at: string; score: number | null }>(
          admin,
          "selfeval_reports",
          "created_at, score",
          (q) =>
            q.eq("profile_id", studentId).eq("report_type", "verification"),
        )
      : ([] as { created_at: string; score: number | null }[]),
    readAll<{
      last_seen_at: string | null;
      time_zone: string | null;
    }>(admin, "profiles", "last_seen_at, time_zone", (q) =>
      q.eq("id", studentId),
    ),
    uses("selfeval")
      ? readAll<{
          updated_at: string;
          current_step: number;
          status: string;
        }>(
          admin,
          "selfeval_sessions",
          "updated_at, current_step, status",
          (q) => q.eq("profile_id", studentId),
        )
      : [],
    uses("goal")
      ? readAll<{ ideal_susi: number | null; min_susi: number | null }>(
          admin,
          "goal_student_state",
          "ideal_susi, min_susi",
          (q) => q.eq("profile_id", studentId),
          "profile_id",
        )
      : [],
  ]);

  const diagnosesNewestFirst = [...diagnosis].sort((a, b) =>
    b.diagnosed_at.localeCompare(a.diagnosed_at),
  );
  const selfevalSession = lastBy(selfevalSessions, (s) => s.updated_at);

  const goal = goalStudent[0];
  // 학생의 하루(목표 기록 기준)와 보는 사람의 하루(접속 일수 기준)는 시간대가 다를 수 있다.
  const studentZone = seenRows[0]?.time_zone;
  // 목표를 쓰는데 시간대를 모르면 주간 창을 정할 수 없으니 오류로 드러낸다. 쓰지 않으면 이 값은 쓰이지 않는다.
  if (uses("goal") && !studentZone)
    throw new Error("student time zone missing");
  const today = ymdIn(now, studentZone ?? viewerZone);
  const lastSeenAt = seenRows[0]?.last_seen_at ?? null;
  // 접속한 날과 오늘의 달력 날짜 차이(보는 사람 시간대). 기록이 없으면 null(미접속 규칙을 건너뛴다).
  const daysSinceLastSeen = lastSeenAt
    ? diffDaysYMD(ymdIn(lastSeenAt, viewerZone), ymdIn(now, viewerZone))
    : null;
  const windows = weekWindows(today);
  const schedule = isRecord(goal?.study_schedule)
    ? (goal?.study_schedule as GoalSchedule)
    : null;
  // 표와 문구는 최근 날짜부터 읽으므로 뒤집어 둔다.
  const days = buildGoalDays(windows.thisWeek, records, schedule).reverse();
  const week = summarizeGoalWeek(days);
  const lastDays = buildGoalDays(
    windows.previousWeek,
    records,
    schedule,
  ).reverse();
  const lastWeek = summarizeGoalWeek(lastDays);
  const sinceWeek = windows.thisWeek;
  const grade = goal?.grade ?? null;
  const system = deriveGradeSystem(grade, today);

  const sessionIds = perf.map((s) => s.id);
  const session = lastBy(inquiry, (s) => s.updated_at);
  const topicIds = perf
    .map((s) => s.selected_topic_id)
    .filter((id): id is string => typeof id === "string");
  const [perfReports, topics, performanceTopics, inquiryReports] =
    await Promise.all([
      readIf(sessionIds.length, () =>
        readAll<{ session_id: string; score: number | null }>(
          admin,
          "performance_reports",
          "session_id, score",
          (q) => q.in("session_id", sessionIds).eq("report_type", "evaluation"),
        ),
      ),
      readIf(session?.selected_topic_id, () =>
        readAll<{ fit: string; detail: unknown }>(
          admin,
          "inquiry_topics",
          "fit, detail",
          (q) => q.eq("id", session?.selected_topic_id as string),
        ),
      ),
      readIf(topicIds.length, () =>
        readAll<{ id: string; title: string | null }>(
          admin,
          "performance_topics",
          "id, title",
          (q) => q.in("id", topicIds),
        ),
      ),
      readIf(session?.latest_evaluation_id, () =>
        readAll<{ score: number | null }>(
          admin,
          "inquiry_reports",
          "score",
          (q) => q.eq("id", session?.latest_evaluation_id as string),
        ),
      ),
    ]);
  // 피드백 완료 = 평가 리포트가 만들어진 과제(결정 4). 과제마다 점수는 하나만 센다.
  const doneSessions = [...new Set(perfReports.map((r) => r.session_id))];
  const scores = doneSessions
    .map((id) => perfReports.find((r) => r.session_id === id)?.score)
    .filter((s): s is number => typeof s === "number");
  const pendingSessions = perf.filter((s) => !doneSessions.includes(s.id));

  const usedMap = Object.fromEntries(
    (
      [
        "diagnosis",
        "goal",
        "growth",
        "performance",
        "selfeval",
        "inquiry",
      ] as const
    ).map((k) => [k, uses(k)]),
  ) as Record<ServiceKey, boolean>;

  const latestAreas = areaSetFrom(diagnosesNewestFirst[0]);
  const previousAreas = areaSetFrom(diagnosesNewestFirst[1]);
  const previousSameVersion =
    latestAreas && previousAreas?.version === latestAreas.version
      ? previousAreas
      : null;
  return {
    lastSeenAt,
    diagnosisAreas: latestAreas,
    diagnosisPreviousAreas: previousSameVersion,
    diagnosisPrevious:
      previousSameVersion?.version === "v2" ? previousSameVersion.areas : null,
    diagnosisMeta: diagnosisMetaFrom(diagnosesNewestFirst[0]),
    metrics: {
      used: usedMap,
      diagnosis: diagnosisFrom(diagnosesNewestFirst[0]),
      diagnosisView: latestAreas ? diagnosisViewOf(latestAreas) : null,
      goal: uses("goal")
        ? {
            week,
            naesinChangeScore: changeOf(goal?.naesin_scores, (prev, cur) =>
              naesinRecordChange(prev, cur, system === "5등급제" ? 5 : 9),
            ),
            mockChangeScore: changeOf(goal?.mock_exam_scores, (prev, cur) =>
              mockChangeScore(prev.value, cur.value),
            ),
          }
        : null,
      growth: growthFrom(lastBy(growth, (r) => r.created_at)),
      performance: uses("performance")
        ? {
            avgScore: scores.length
              ? scores.reduce((a, b) => a + b, 0) / scores.length
              : null,
            tasks: sessionIds.length,
            feedbackDone: doneSessions.length,
          }
        : null,
      inquiry: uses("inquiry")
        ? {
            topicFit: FIT_BY_LABEL[topics[0]?.fit ?? ""] ?? null,
            reportScore: inquiryReports[0]?.score ?? null,
          }
        : null,
      selfeval: uses("selfeval")
        ? {
            verifyScore:
              lastBy(
                selfeval.filter((r) => r.score !== null),
                (r) => r.created_at,
              )?.score ?? null,
          }
        : null,
    },
    goalFacts: uses("goal")
      ? {
          week,
          lastWeek: lastWeek.setDays > 0 ? lastWeek : null,
          previousDays: lastDays,
          days,
          streak: streakOf(days),
          daysSinceLastSeen,
          reasons: records
            .filter((r) => sinceWeek.includes(r.record_date))
            .flatMap((r) => (Array.isArray(r.reasons) ? r.reasons : [])),
          lastWeekAvgActual: avgActual(lastDays),
        }
      : null,
    performanceTasks: perf.map((s) => ({
      id: s.id,
      title:
        performanceTopics.find((t) => t.id === s.selected_topic_id)?.title ??
        null,
      subject: s.subject,
      done: doneSessions.includes(s.id),
      score: perfReports.find((r) => r.session_id === s.id)?.score ?? null,
    })),
    pendingPerformance: pendingSessions.map((s) => ({
      title:
        performanceTopics.find((t) => t.id === s.selected_topic_id)?.title ??
        null,
      subject: s.subject,
    })),
    inquiryTopic: topicTitle(topics[0]?.detail),
    inquiryStage: session ? inquiryStageOf(session) : null,
    selfevalStage: selfevalSession ? selfevalStageOf(selfevalSession) : null,
    growthKeywords: narrativeKeywords(growth),
    grade,
    targets: goal
      ? {
          ideal: target(
            goal.ideal_university,
            goal.ideal_department,
            goalState[0]?.ideal_susi,
          ),
          min: target(
            goal.min_university,
            goal.min_department,
            goalState[0]?.min_susi,
          ),
        }
      : null,
  };
}
