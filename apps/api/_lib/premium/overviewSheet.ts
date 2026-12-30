// 학생종합현황표를 만드는 함수 하나. 보는 사람(viewer)에 따라 무엇을 담을지 여기서 정한다.
// 열람 범위와 회원 판정은 부르는 라우트가 먼저 한다. 코칭 메모는 담지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import { round1 } from "@winning/core/goal/report/aggregate.js";
import { ymdIn } from "@winning/core/time/day.js";
import type {
  OverviewCoaching,
  OverviewSheet,
} from "@winning/shared/premium/overview.js";
import { summaryLine } from "#api/_lib/console/coaching.js";
import { buildCoaching } from "#api/_lib/console/coachingBuild.js";
import { loadTenant, readAll } from "#api/_lib/console/directory.js";
import {
  buildGoalDays,
  summarizeGoalWeek,
  weekWindows,
} from "#api/_lib/console/goalRate.js";
import { loadServiceUsage } from "#api/_lib/console/serviceUsage.js";
import { loadStudentZones } from "#api/_lib/console/studentZone.js";
import { mergeStudyHoursWithTimer } from "#api/_lib/goal/studyHours.js";
import { doneCount } from "#api/_lib/premium/consoleColumns.js";
import { premiumDday } from "#api/_lib/premium/dday.js";
import { readMaterialSummary } from "#api/_lib/premium/materialSummary.js";
import { listMaterials } from "#api/_lib/premium/materials.js";
import {
  countVisible,
  filterVisibleMaterials,
} from "#api/_lib/premium/parentMaterials.js";
import { canParentView } from "#api/_lib/premium/parentView.js";
import { loadServiceProgress } from "#api/_lib/premium/serviceProgress.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

type OverviewViewer =
  | { kind: "consultant" }
  | { kind: "student" }
  | { kind: "parent"; parentId: string };

interface OverviewInput {
  studentId: string;
  tenantId: string;
  viewer: OverviewViewer;
  /** 요청의 시간대. 학생과 학부모에게 코칭을 담을 때 필요하다. */
  viewerZone?: string | undefined;
  now?: Date;
}

type OverviewRequest = OverviewInput & { now: Date };

type GoalRecords = Parameters<typeof buildGoalDays>[1];
type GoalSchedule = Parameters<typeof buildGoalDays>[2];
type TimerRow = Pick<
  Tables<"goal_timer_sessions">,
  "session_date" | "duration_seconds"
>;

type ProfileRow = Pick<Tables<"profiles">, "name" | "username">;
type EnrollmentRow = Pick<Tables<"student_enrollments">, "grade">;
type DesignationRow = Pick<
  Tables<"premium_designations">,
  "end_date" | "time_zone" | "released_at"
>;

// 학부모 판정에 넘기는 구간. 어느 시간대든 최근 7일을 덮는 날수다.
const PARENT_SPAN_DAYS = 8;
const DAY_MS = 86_400_000;

async function loadStudyTime(
  admin: SupabaseClient,
  studentId: string,
  now: Date,
): Promise<OverviewSheet["studyTime"]> {
  const zone = (await loadStudentZones(admin, [studentId])).get(studentId);
  if (!zone) return null;
  const dates = weekWindows(ymdIn(now, zone)).thisWeek;
  const [records, [goal], sessions] = await Promise.all([
    readAll<GoalRecords[number]>(
      admin,
      "goal_daily_records",
      "record_date, study_hours, target_ideal_hours, target_min_hours",
      (q) => q.eq("profile_id", studentId).in("record_date", dates),
      "record_date",
    ),
    readAll<{ study_schedule: GoalSchedule }>(
      admin,
      "goal_students",
      "study_schedule",
      (q) => q.eq("profile_id", studentId),
      "profile_id",
    ),
    readAll<TimerRow>(
      admin,
      "goal_timer_sessions",
      "session_date, duration_seconds",
      (q) =>
        q
          .eq("profile_id", studentId)
          .in("session_date", dates)
          .not("ended_at", "is", null),
    ),
  ]);
  // 목표는 기록이나 요일별 계획 그대로 두고 실제 시간만 타이머와 병합한다.
  const goalDays = buildGoalDays(
    dates,
    records,
    goal?.study_schedule ?? null,
  ).map((d) => {
    const seconds = sessions
      .filter((row) => row.session_date === d.date)
      .reduce((sum, row) => sum + (row.duration_seconds ?? 0), 0);
    const timer = round1(seconds / 3600);
    return { ...d, actual: mergeStudyHoursWithTimer(d.actual, timer) };
  });
  const { setDays, metDays } = summarizeGoalWeek(goalDays);
  const totalHours = goalDays.reduce((sum, d) => sum + d.actual, 0);
  return {
    days: goalDays.map(({ date, weekday, actual }) => ({
      date,
      weekday,
      hours: actual,
    })),
    totalHours,
    averageHours: totalHours / dates.length,
    metDays: setDays === 0 ? null : metDays,
    setDays,
  };
}

async function loadDday(
  admin: SupabaseClient,
  { studentId, tenantId, viewer, now }: OverviewRequest,
): Promise<number | null> {
  const rows = await readAll<DesignationRow>(
    admin,
    "premium_designations",
    "end_date, time_zone, released_at",
    (q) => q.eq("tenant_id", tenantId).eq("student_id", studentId),
  );
  const open = rows.find((row) => row.released_at === null);
  if (!open) return null;
  return premiumDday(
    { endDate: open.end_date, timeZone: open.time_zone },
    viewer.kind === "consultant" ? "consultant" : "member",
    now,
  );
}

async function loadStudent(
  admin: SupabaseClient,
  { studentId, tenantId, viewer }: OverviewRequest,
): Promise<OverviewSheet["student"]> {
  const { schoolYear } = await loadTenant(admin, tenantId);
  const [[profile], [enrollment]] = await Promise.all([
    readAll<ProfileRow>(admin, "profiles", "name, username", (q) =>
      q.eq("id", studentId),
    ),
    readAll<EnrollmentRow>(admin, "student_enrollments", "grade", (q) =>
      q
        .eq("tenant_id", tenantId)
        .eq("student_id", studentId)
        .eq("school_year", schoolYear)
        .eq("status", "active"),
    ),
  ]);
  return {
    name: profile?.name ?? "",
    // 아이디는 이메일일 수 있어 학부모에게는 주지 않는다.
    loginId: viewer.kind === "parent" ? null : (profile?.username ?? null),
    grade: enrollment?.grade ?? null,
  };
}

/** 이 구간의 자료를 보여 줄지. 선택 동의가 없는 계약 학부모만 막히고 판정은 U2 의 DB 함수가 한다. */
async function canShow(
  admin: SupabaseClient,
  { studentId, viewer, now }: OverviewRequest,
  from: Date,
): Promise<boolean> {
  if (viewer.kind !== "parent") return true;
  return canParentView(admin, viewer.parentId, studentId, {
    from: from.toISOString(),
    to: now.toISOString(),
  });
}

async function loadProgress(
  admin: SupabaseClient,
  studentId: string,
): Promise<NonNullable<OverviewSheet["progress"]>> {
  const progress = await loadServiceProgress(admin, [studentId]);
  return {
    doneCount: doneCount(progress, studentId),
    services: progress.get(studentId) as NonNullable<
      OverviewSheet["progress"]
    >["services"],
  };
}

/** 학부모에게는 숨은 자료의 수를 알리지 않게 볼 수 있는 자료만 다시 센다. */
async function loadMaterials(
  admin: SupabaseClient,
  { studentId, tenantId, viewer }: OverviewRequest,
): Promise<NonNullable<OverviewSheet["materials"]>> {
  const { schoolYear } = await loadTenant(admin, tenantId);
  const summary = await readMaterialSummary(admin, studentId, schoolYear);
  if (viewer.kind !== "parent") return summary;
  const visible = await filterVisibleMaterials(
    admin,
    viewer.parentId,
    studentId,
    await listMaterials(admin, studentId),
  );
  return countVisible(summary, visible);
}

/** 선생님 화면의 코칭 계산에서 회원에게 보일 값만 하나씩 골라 담는다. spread 로 넘기지 않는다. */
async function loadCoaching(
  admin: SupabaseClient,
  { studentId, viewerZone }: OverviewRequest,
  grade: string | null,
): Promise<OverviewCoaching | undefined> {
  if (!viewerZone) throw new TimeZoneRequiredError();
  const [usage, zones] = await Promise.all([
    loadServiceUsage(admin, [studentId]),
    loadStudentZones(admin, [studentId]),
  ]);
  const used = usage.get(studentId) ?? [];
  // 목표관리의 주간 창은 학생 시간대로 자른다. 모르면 코칭만 빼고 표는 그대로 준다.
  if (used.includes("goal") && !zones.has(studentId)) return undefined;
  const { axesResult, competencies, text, type } = await buildCoaching(
    admin,
    studentId,
    used,
    grade,
    viewerZone,
    true,
  );
  const highlight = (axis: typeof axesResult.strongest) =>
    axis && axis.score !== null ? { name: axis.name, score: axis.score } : null;
  return {
    summary: summaryLine(axesResult),
    // 이탈 복귀(C1) 문장은 접속 일수와 선생님에게 하는 말이 있어 회원에게는 바꿔 준다.
    priorityTask:
      type.code === "C1" && text.priorityTask !== null
        ? "최근 학습 기록이 없어 학습이 멈춘 상태입니다. 우선 과제는 최소 목표시간부터 다시 시작하는 것입니다."
        : text.priorityTask,
    strengths: text.strengths,
    weaknesses: text.weaknesses,
    careerPlan: text.careerPlan,
    studyMethods: text.studyMethods,
    axes: axesResult.axes.map((a) => ({
      key: a.key,
      name: a.name,
      score: a.score,
      status: a.status,
      missingServices: a.missingServices,
    })),
    highlights: {
      strongest: highlight(axesResult.strongest),
      weakest: highlight(axesResult.weakest),
    },
    competencies: competencies.map((c) => ({
      key: c.key,
      name: c.name,
      score: c.score,
      basisUsed: c.basisUsed,
      basisTotal: c.basisTotal,
    })),
    serviceCards: text.serviceCards.map((c) => ({
      service: c.service,
      name: c.name,
      state: c.state,
      chip: c.chip,
      tone: c.tone,
      value: c.value,
      // 선생님 화면의 문구는 선생님에게 하는 말이라 회원에게 맞게 바꾼다.
      detail:
        c.state === "no_goal"
          ? "하루 이상, 최소 목표시간을 먼저 설정해 주세요"
          : c.detail,
    })),
  };
}

export async function buildOverviewSheet(
  admin: SupabaseClient,
  input: OverviewInput,
): Promise<OverviewSheet> {
  const request = { now: new Date(), ...input };
  const { studentId, now } = request;
  // 진행은 모든 기록으로 만들어 처음부터, 공부시간은 최근 기록만 읽어 최근 구간으로 판정한다.
  // 자료함은 자료마다 만든 때로 거르므로 여기서는 지금 열람할 수 있는지만 본다.
  const [student, dday, showsProgress, showsStudyTime, showsMaterials] =
    await Promise.all([
      loadStudent(admin, request),
      loadDday(admin, request),
      canShow(admin, request, new Date(0)),
      canShow(
        admin,
        request,
        new Date(now.getTime() - PARENT_SPAN_DAYS * DAY_MS),
      ),
      canShow(admin, request, now),
    ]);
  // 코칭도 진행처럼 모든 기록으로 계산한다. 선생님은 개인종합코칭 화면이 따로 있다.
  const showsCoaching = showsProgress && request.viewer.kind !== "consultant";
  const [progress, studyTime, materials, coaching] = await Promise.all([
    showsProgress ? loadProgress(admin, studentId) : undefined,
    showsStudyTime ? loadStudyTime(admin, studentId, now) : undefined,
    showsMaterials ? loadMaterials(admin, request) : undefined,
    showsCoaching ? loadCoaching(admin, request, student.grade) : undefined,
  ]);
  return {
    student,
    dday,
    ...(progress && { progress }),
    ...(studyTime !== undefined && { studyTime }),
    ...(materials && { materials }),
    ...(coaching && { coaching }),
  };
}
