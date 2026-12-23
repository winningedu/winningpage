// 관리자 자기평가서 세션 목록(GET /api/admin/selfeval-sessions)과 상세(.../:id)의 순수 규칙.
// 쿼리 파싱, 검색 필터 조립, 행 변환만 둔다. DB 호출은 핸들러가 한다.
// 페이지 파싱은 성장설계 운영 목록과 같은 규칙이라 그대로 가져다 쓴다.

import type { Tables } from "@winning/core/db/database.types.js";
import { parseListQuery } from "#api/_lib/growth/ops/list.js";
import { escapeIlikeForOr } from "#api/_lib/ilike.js";
import { parseStepState, progress } from "#api/_lib/selfeval/session.js";
import type { ReportType, StepTerminal } from "#api/_lib/selfeval/types.js";

export type { ProfileSummary } from "#api/_lib/types.js";

import type { ProfileSummary } from "#api/_lib/types.js";

export interface SessionsFilter {
  status: "draft" | "in_progress" | "completed" | "archived" | null;
  q: string | null;
  page: number;
  pageSize: number;
}

type RawQuery = Record<string, string | string[] | undefined>;

export type SessionListRow = Pick<
  Tables<"selfeval_sessions">,
  | "id"
  | "profile_id"
  | "status"
  | "current_step"
  | "academic_year"
  | "semester"
  | "area"
  | "subject"
  | "activity_name"
  | "regenerate_count"
  | "ledger_id"
  | "ledger_reversed_at"
  | "last_activity_at"
  | "completed_at"
> & {
  step_state: unknown;
};

export type SessionProgress = ReturnType<typeof progress>;

export interface SessionListItem {
  id: string;
  profileId: string;
  studentName: string | null;
  email: string | null;
  status: string;
  currentStep: number;
  academicYear: number | null;
  semester: number | null;
  area: string | null;
  subject: string | null;
  activityName: string | null;
  regenerateCount: number;
  ledgerId: string | null;
  ledgerReversedAt: string | null;
  terminal: StepTerminal | null;
  progress: SessionProgress;
  lastActivityAt: string;
  completedAt: string | null;
}

export type DetailActivityRow = Pick<
  Tables<"selfeval_session_activities">,
  "activity_record_id" | "role" | "fit_score" | "analysis_source"
>;

// report_type 은 DB 에서 text 지만 selfeval_reports_report_type_check 가 네 값으로 묶는다.
export type DetailReportRow = Pick<
  Tables<"selfeval_reports">,
  "id" | "revision" | "score" | "created_at"
> & { report_type: ReportType };

export function parseSessionsQuery(
  raw: RawQuery,
): { ok: true; query: SessionsFilter } | { ok: false; reason: string } {
  return parseListQuery(raw);
}

/**
 * PostgREST or() 필터 문자열. 프로필(이름, 이메일) 검색 결과 id 와 과목 부분 일치를 함께 건다.
 * 프로필이 하나도 없으면 과목 조건만 남긴다(빈 in() 은 구문 오류).
 */
export function buildSearchFilter(q: string, profileIds: string[]): string {
  const subject = `subject.ilike.%${escapeIlikeForOr(q)}%`;
  if (profileIds.length === 0) return subject;
  return `profile_id.in.(${profileIds.join(",")}),${subject}`;
}

export function toSessionListItem(
  row: SessionListRow,
  profile: ProfileSummary | undefined,
): SessionListItem {
  const state = parseStepState(row.step_state);
  return {
    id: row.id,
    profileId: row.profile_id,
    studentName: profile?.name ?? null,
    email: profile?.email ?? null,
    status: row.status,
    currentStep: row.current_step,
    academicYear: row.academic_year,
    semester: row.semester,
    area: row.area,
    subject: row.subject,
    activityName: row.activity_name,
    regenerateCount: row.regenerate_count,
    ledgerId: row.ledger_id,
    ledgerReversedAt: row.ledger_reversed_at,
    terminal: state.terminal ?? null,
    progress: progress(state),
    lastActivityAt: row.last_activity_at,
    completedAt: row.completed_at,
  };
}

export function toSessionDetail(
  session: SessionListRow & Record<string, unknown>,
  profile: ProfileSummary | undefined,
  activities: DetailActivityRow[],
  reports: DetailReportRow[],
) {
  const item = toSessionListItem(session, profile);
  return {
    session,
    studentName: item.studentName,
    email: item.email,
    terminal: item.terminal,
    progress: item.progress,
    activities: activities.map((a) => ({
      activityRecordId: a.activity_record_id,
      role: a.role,
      fitScore: a.fit_score,
      analysisSource: a.analysis_source,
    })),
    reports: reports.map((r) => ({
      id: r.id,
      type: r.report_type,
      revision: r.revision,
      score: r.score,
      createdAt: r.created_at,
    })),
  };
}
