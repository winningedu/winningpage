// api/selfeval 이 쓰는 얇은 DB 계층. 판단 로직은 sessionBody, pickBody, view, reply 에 있다.
// service_role 로 읽고 쓰므로 모든 쿼리에 profile_id 조건을 건다. 단위 테스트는 두지 않는다.

import type { Tables } from "@winning/core/db/database.types.js";
import {
  MANUAL_ACTIVITY_ERROR,
  MANUAL_ACTIVITY_LIMIT_MESSAGE,
} from "@winning/shared/growth/manual-activity.js";
import { must, mustHave } from "#api/_lib/db/must.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import {
  extractGrowthSnapshot,
  type GrowthReportRowLike,
  type PlanItemRowLike,
} from "#api/_lib/selfeval/growth.js";
import {
  type ClaimResult,
  interpretClaim,
} from "#api/_lib/selfeval/session.js";
import type {
  ActivityRecordLike,
  Area,
  GrowthSnapshot,
  ModelStepKey,
  RecordLink,
  ReportRow,
  SessionActivityRow,
  SessionListRow,
  SessionRow,
  StepIssue,
  StudentProfileRow,
} from "#api/_lib/selfeval/types.js";
import type { SessionActivityWithRecord } from "#api/_lib/selfeval/view.js";
import { consumeTenantUsage } from "#api/_lib/tenantUsage.js";
import type { Db, UsageBasis } from "#api/_lib/types.js";
import { readChargeBasis, readChargedBasis } from "#api/_lib/usageBasis.js";

interface FinishStepArgs {
  ok: boolean;
  patch?: Record<string, unknown>;
  issues?: StepIssue[];
  extraAttempts?: number;
}

interface FinalizeArgs {
  promoted: Record<string, unknown>;
  sections: unknown;
  charCount: unknown;
  score: number;
}

interface ReportInsert {
  report_type: ReportRow["report_type"];
  sections: unknown;
  char_count: unknown;
  score: number | null;
  mandatory_fixes: unknown;
}

type RecordLinkRow = Pick<
  Tables<"selfeval_record_links">,
  | "session_id"
  | "from_record_id"
  | "to_record_id"
  | "confirmed"
  | "deleted"
  | "note"
  | "quote_from"
  | "quote_to"
> & {
  link_type: RecordLink["type"];
  strength: RecordLink["strength"];
  source: RecordLink["source"];
};

/** activity_records 에서 읽는 7항목과 식별 컬럼. */
export type ActivityRecordRow = Pick<
  Tables<"activity_records">,
  | "id"
  | "subject_group"
  | "subject"
  | "topic"
  | "concept"
  | "method"
  | "result"
  | "limitation"
  | "created_at"
  | "submitted_at"
  | "summary"
  | "reflection"
  | "parent_record_id"
  | "course_name"
> & {
  source_program: "performance" | "deep" | "self" | "manual" | "upload";
  status: "planned" | "draft" | "confirmed" | "final";
  grade_label: "고1" | "고2" | "고3" | null;
  semester: 1 | 2 | null;
  numbers: unknown;
  sources: unknown;
  record_status: "completed" | "in_progress" | "plan" | null;
  entry_kind: "performance" | "deep" | "activity" | null;
};

export type { Db };

export type ReportScoreRow = Pick<
  ReportRow,
  "session_id" | "report_type" | "revision" | "score"
>;

export type TerminateResult =
  | { ok: true; needsReverse: boolean; ledgerId: string | null }
  | { ok: false; reason: "not_found" | "not_open" };

const PG_UNIQUE_VIOLATION = "23505";

const LIST_COLUMNS =
  "id, status, current_step, academic_year, semester, area, subject, activity_name, step_state, last_activity_at, completed_at";

const SESSION_ACTIVITY_COLUMNS =
  "activity_record_id, role, fit_score, fit_reasons, analysis, analysis_source";

const RECORD_COLUMNS =
  "id, source_program, status, grade_label, semester, subject_group, subject, topic, concept, method, result, limitation, numbers, sources, created_at, submitted_at, record_status, summary, reflection, parent_record_id, course_name, entry_kind";

const LINK_COLUMNS =
  "session_id, from_record_id, to_record_id, link_type, strength, source, confirmed, deleted, note, quote_from, quote_to";

const REPORT_COLUMNS =
  "id, session_id, report_type, revision, sections, char_count, score, mandatory_fixes, created_at";

// ---------------------------------------------------------------------------
// 변환
// ---------------------------------------------------------------------------

export function toActivityLike(row: ActivityRecordRow): ActivityRecordLike {
  return {
    id: row.id,
    sourceProgram: row.source_program,
    status: row.status,
    gradeLabel: row.grade_label,
    semester: row.semester,
    subjectGroup: row.subject_group,
    subject: row.subject,
    topic: row.topic,
    concept: row.concept,
    method: row.method,
    result: row.result,
    limitation: row.limitation,
    numbers: row.numbers,
    sources: row.sources,
    createdAt: row.created_at,
    submittedAt: row.submitted_at,
    recordStatus: row.record_status,
    summary: row.summary,
    reflection: row.reflection,
    parentRecordId: row.parent_record_id,
    courseName: row.course_name,
    entryKind: row.entry_kind,
  };
}

export function recordLinkFromRow(row: RecordLinkRow): RecordLink {
  return {
    fromId: row.from_record_id,
    toId: row.to_record_id,
    type: row.link_type,
    strength: row.strength,
    source: row.source,
    confirmed: row.confirmed,
    deleted: row.deleted,
    note: row.note,
    quoteFrom: row.quote_from,
    quoteTo: row.quote_to,
  };
}

export function recordLinkToRow(sessionId: string, l: RecordLink) {
  return {
    session_id: sessionId,
    from_record_id: l.fromId,
    to_record_id: l.toId,
    link_type: l.type,
    strength: l.strength,
    source: l.source,
    confirmed: l.confirmed,
    deleted: l.deleted,
    note: l.note,
    quote_from: l.quoteFrom,
    quote_to: l.quoteTo,
  };
}

// ---------------------------------------------------------------------------
// 세션
// ---------------------------------------------------------------------------

export async function loadSession(
  db: Db,
  userId: string,
  sessionId: string,
): Promise<SessionRow | null> {
  return must(
    await db
      .from("selfeval_sessions")
      .select("*")
      .eq("id", sessionId)
      .eq("profile_id", userId)
      .maybeSingle(),
    "selfeval_sessions 조회 실패",
  ) as SessionRow | null;
}

/** 미완 세션(draft, in_progress). 학생당 1개만 허용되는 제약이 있다. */
export async function loadOpenSession(
  db: Db,
  userId: string,
): Promise<SessionRow | null> {
  return must(
    await db
      .from("selfeval_sessions")
      .select("*")
      .eq("profile_id", userId)
      .in("status", ["draft", "in_progress"])
      .maybeSingle(),
    "selfeval_sessions 조회 실패",
  ) as SessionRow | null;
}

export async function listSessions(
  db: Db,
  userId: string,
): Promise<SessionListRow[]> {
  return must(
    await db
      .from("selfeval_sessions")
      .select(LIST_COLUMNS)
      .eq("profile_id", userId)
      .order("last_activity_at", { ascending: false }),
    "selfeval_sessions 목록 조회 실패",
  ) as SessionListRow[];
}

export async function insertSession(
  db: Db,
  row: Record<string, unknown>,
): Promise<
  { ok: true; session: SessionRow } | { ok: false; code: "OPEN_EXISTS" }
> {
  const { data, error } = await db
    .from("selfeval_sessions")
    .insert(row)
    .select("*")
    .single();
  if (error?.code === PG_UNIQUE_VIOLATION) {
    return { ok: false, code: "OPEN_EXISTS" };
  }
  if (error) throw new Error(`selfeval_sessions 생성 실패: ${error.message}`);
  return { ok: true, session: data as SessionRow };
}

export async function updateSession(
  db: Db,
  userId: string,
  sessionId: string,
  patch: Record<string, unknown>,
): Promise<SessionRow> {
  return mustHave(
    must(
      await db
        .from("selfeval_sessions")
        .update(patch)
        .eq("id", sessionId)
        .eq("profile_id", userId)
        .select("*")
        .maybeSingle(),
      "selfeval_sessions 갱신 실패",
    ) as SessionRow | null,
    "selfeval_sessions 갱신",
  );
}

/** 완료 세션 중 성장설계 회신이 남은 것. 다음 진입 때 다시 보낸다. */
export async function loadSessionsWithReplyPending(
  db: Db,
  userId: string,
): Promise<Pick<SessionRow, "id" | "status" | "reply_pending">[]> {
  return must(
    await db
      .from("selfeval_sessions")
      .select("id, status, reply_pending")
      .eq("profile_id", userId)
      .eq("status", "completed")
      .not("reply_pending", "is", null),
    "selfeval_sessions 회신 대기 조회 실패",
  ) as Pick<SessionRow, "id" | "status" | "reply_pending">[];
}

// ---------------------------------------------------------------------------
// 세션 활동
// ---------------------------------------------------------------------------

/** 세션 활동과 연결된 activity_records 7항목을 두 번 조회해 합친다. 핵심 활동이 먼저 온다. */
export async function loadSessionActivities(
  db: Db,
  userId: string,
  sessionId: string,
): Promise<SessionActivityWithRecord[]> {
  const rows = must(
    await db
      .from("selfeval_session_activities")
      .select(SESSION_ACTIVITY_COLUMNS)
      .eq("session_id", sessionId)
      .eq("profile_id", userId)
      .order("role", { ascending: true }),
    "selfeval_session_activities 조회 실패",
  ) as SessionActivityRow[];
  if (rows.length === 0) return [];
  const records = must(
    await db
      .from("activity_records")
      .select(RECORD_COLUMNS)
      .eq("profile_id", userId)
      .in(
        "id",
        rows.map((r) => r.activity_record_id),
      ),
    "activity_records 조회 실패",
  ) as ActivityRecordRow[];
  const byId = new Map(records.map((r) => [r.id, toActivityLike(r)]));
  return rows.map((r) => ({
    ...r,
    record: mustHave(byId.get(r.activity_record_id), "연결된 활동 기록"),
  }));
}

export async function replaceSessionActivities(
  db: Db,
  userId: string,
  sessionId: string,
  rows: Record<string, unknown>[],
): Promise<void> {
  must(
    await db
      .from("selfeval_session_activities")
      .delete()
      .eq("session_id", sessionId)
      .eq("profile_id", userId),
    "selfeval_session_activities 삭제 실패",
  );
  if (rows.length === 0) return;
  must(
    await db.from("selfeval_session_activities").insert(rows),
    "selfeval_session_activities 저장 실패",
  );
}

// ---------------------------------------------------------------------------
// 리포트
// ---------------------------------------------------------------------------

export async function loadReports(
  db: Db,
  userId: string,
  sessionId: string,
): Promise<ReportRow[]> {
  return must(
    await db
      .from("selfeval_reports")
      .select(REPORT_COLUMNS)
      .eq("session_id", sessionId)
      .eq("profile_id", userId)
      .order("created_at", { ascending: true }),
    "selfeval_reports 조회 실패",
  ) as ReportRow[];
}

/** 목록 점수용. 여러 세션의 final, verification 리포트를 한 번의 in 쿼리로 읽는다. */
export async function loadLatestReportsByType(
  db: Db,
  userId: string,
  sessionIds: string[],
): Promise<ReportScoreRow[]> {
  if (sessionIds.length === 0) return [];
  return must(
    await db
      .from("selfeval_reports")
      .select("session_id, report_type, revision, score")
      .eq("profile_id", userId)
      .in("session_id", sessionIds)
      .in("report_type", ["final", "verification"]),
    "selfeval_reports 점수 조회 실패",
  ) as ReportScoreRow[];
}

// ---------------------------------------------------------------------------
// 활동 기록
// ---------------------------------------------------------------------------

/** 자기평가서가 만든 기록(self)은 재료가 아니라 제외한다. planned 도 상태와 함께 돌려준다. */
export async function loadActivityRecords(
  db: Db,
  userId: string,
): Promise<ActivityRecordLike[]> {
  const rows = must(
    await db
      .from("activity_records")
      .select(RECORD_COLUMNS)
      .eq("profile_id", userId)
      .neq("source_program", "self"),
    "activity_records 조회 실패",
  ) as ActivityRecordRow[];
  return rows.map(toActivityLike);
}

// ---------------------------------------------------------------------------
// 활동 기록 연계(selfeval_record_links). 호출자가 세션 소유를 먼저 확인한다.
// ---------------------------------------------------------------------------

export async function loadRecordLinks(
  db: Db,
  sessionId: string,
): Promise<RecordLink[]> {
  const rows = must(
    await db
      .from("selfeval_record_links")
      .select(LINK_COLUMNS)
      .eq("session_id", sessionId),
    "selfeval_record_links 조회 실패",
  ) as RecordLinkRow[];
  return rows.map(recordLinkFromRow);
}

/** 쌍마다 한 행이다. 이미 있는 쌍(지운 것 포함)은 건드리지 않아 지운 연계가 되살아나지 않는다. */
export async function insertModelLinks(
  db: Db,
  sessionId: string,
  links: RecordLink[],
): Promise<void> {
  if (links.length === 0) return;
  must(
    await db.from("selfeval_record_links").upsert(
      links.map((l) => recordLinkToRow(sessionId, l)),
      {
        onConflict: "session_id,from_record_id,to_record_id",
        ignoreDuplicates: true,
      },
    ),
    "selfeval_record_links 저장 실패",
  );
}

/** 학생이 바꾼 연계 한 행을 쓴다. 같은 쌍의 행이 있으면 덮어쓴다. */
export async function saveRecordLink(
  db: Db,
  sessionId: string,
  link: RecordLink,
): Promise<void> {
  must(
    await db
      .from("selfeval_record_links")
      .upsert(recordLinkToRow(sessionId, link), {
        onConflict: "session_id,from_record_id,to_record_id",
      }),
    "selfeval_record_links 저장 실패",
  );
}

export async function countActivities(db: Db, userId: string): Promise<number> {
  const { count, error } = await db
    .from("activity_records")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", userId)
    .neq("source_program", "self")
    .neq("status", "planned");
  if (error)
    throw new Error(`activity_records 건수 조회 실패: ${error.message}`);
  return count ?? 0;
}

/** 같은 영역과 같은 과목(교과) 또는 활동명(창체)으로 완료한 세션이 쓴 활동 id. */
export async function loadUsedActivityIds(
  db: Db,
  userId: string,
  area: Area,
  subjectOrName: string,
): Promise<Set<string>> {
  const column = area === "subject" ? "subject" : "activity_name";
  const sessions = must(
    await db
      .from("selfeval_sessions")
      .select("id")
      .eq("profile_id", userId)
      .eq("status", "completed")
      .eq("area", area)
      .eq(column, subjectOrName),
    "selfeval_sessions 사용 이력 조회 실패",
  ) as { id: string }[];
  if (sessions.length === 0) return new Set();
  const used = must(
    await db
      .from("selfeval_session_activities")
      .select("activity_record_id")
      .eq("profile_id", userId)
      .in(
        "session_id",
        sessions.map((s) => s.id),
      ),
    "selfeval_session_activities 사용 이력 조회 실패",
  ) as { activity_record_id: string }[];
  return new Set(used.map((u) => u.activity_record_id));
}

/** 직접 입력 활동 한 행을 넣는다. 학생당 한도(DB 트리거 WC110)에 닿으면 409 MANUAL_ACTIVITY_LIMIT 이다. */
export async function insertManualActivity(
  db: Db,
  row: Record<string, unknown>,
): Promise<string> {
  const result = await db
    .from("activity_records")
    .insert(row)
    .select("id")
    .single();
  if (result.error?.code === "WC110") {
    throw new ProblemError(
      409,
      MANUAL_ACTIVITY_LIMIT_MESSAGE,
      MANUAL_ACTIVITY_ERROR.LIMIT,
    );
  }
  const data = must(result, "activity_records 직접 입력 저장 실패") as {
    id: string;
  };
  return data.id;
}

// ---------------------------------------------------------------------------
// 성장설계와 프로필
// ---------------------------------------------------------------------------

const GROWTH_COLUMNS =
  "id, issued_at, narrative_theme, grade_subthemes, stage, axis_scores, signals";

const PLAN_COLUMNS = "id, title, description, axis, category, program, status";

/** 발행된 완료 회차 중 가장 최근 1건과 그 회차의 자기평가서용 대기 계획 항목. 없으면 null. */
export async function loadLatestGrowth(
  db: Db,
  userId: string,
): Promise<{
  report: GrowthReportRowLike;
  planItems: PlanItemRowLike[];
} | null> {
  const report = must(
    await db
      .from("growth_reports")
      .select(GROWTH_COLUMNS)
      .eq("profile_id", userId)
      .eq("status", "completed")
      .not("issued_at", "is", null)
      .order("issued_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "growth_reports 조회 실패",
  ) as GrowthReportRowLike | null;
  if (report === null) return null;
  const planItems = must(
    await db
      .from("growth_plan_items")
      .select(PLAN_COLUMNS)
      .eq("profile_id", userId)
      .eq("report_id", report.id)
      .eq("program", "self")
      .eq("status", "pending")
      .order("sort_order", { ascending: true }),
    "growth_plan_items 조회 실패",
  ) as PlanItemRowLike[];
  return { report, planItems };
}

export async function loadGrowthSnapshot(
  db: Db,
  userId: string,
): Promise<GrowthSnapshot | null> {
  const latest = await loadLatestGrowth(db, userId);
  return latest === null
    ? null
    : extractGrowthSnapshot(latest.report, latest.planItems);
}

/** 회원(세션 주인)의 시간대. 만료, 학년도, 리포트 날짜의 하루 경계 기준이다. 행이 없으면 던진다. */
export async function loadMemberTimeZone(
  db: Db,
  userId: string,
): Promise<string> {
  const row = must(
    await db
      .from("profiles")
      .select("time_zone")
      .eq("id", userId)
      .maybeSingle(),
    "profiles 시간대 조회 실패",
  ) as { time_zone: string } | null;
  return mustHave(row, "profiles 시간대 조회 실패").time_zone;
}

export async function loadStudentProfile(
  db: Db,
  userId: string,
): Promise<StudentProfileRow | null> {
  return must(
    await db
      .from("student_profiles")
      .select("grade, semester, career, department, universities")
      .eq("profile_id", userId)
      .maybeSingle(),
    "student_profiles 조회 실패",
  ) as StudentProfileRow | null;
}

// ---------------------------------------------------------------------------
// RPC 래퍼. 정본 전이는 DB 함수가 한다.
// ---------------------------------------------------------------------------

function rpcData<T>(
  result: { data: T; error: { message: string } | null },
  name: string,
): T {
  return must(result, `${name} 호출 실패`);
}

export async function terminateSession(
  db: Db,
  userId: string,
  sessionId: string,
  step: ModelStepKey | null,
  reason: string,
): Promise<TerminateResult> {
  const data = rpcData(
    await db.rpc("fn_selfeval_terminate_session", {
      p_session_id: sessionId,
      p_profile_id: userId,
      p_step: step,
      p_reason: reason,
    }),
    "fn_selfeval_terminate_session",
  ) as Record<string, unknown>;
  if (data.ok === true) {
    return {
      ok: true,
      needsReverse: data.needsReverse === true,
      ledgerId: typeof data.ledgerId === "string" ? data.ledgerId : null,
    };
  }
  return {
    ok: false,
    reason: data.reason === "not_found" ? "not_found" : "not_open",
  };
}

export async function reverseCredit(
  db: Db,
  userId: string,
  sessionId: string,
  reason: string,
): Promise<unknown> {
  // 기관 이용권으로 센 실행은 실패해도 횟수를 돌려주지 않는다(결정 98.3).
  const basis = await readChargedBasis(db, userId, {
    kind: "selfeval_session",
    id: sessionId,
  });
  if (basis === "tenant") {
    return { status: "tenant_no_reversal", reversed: false };
  }
  return rpcData(
    await db.rpc("reverse_selfeval_credit", {
      p_session_id: sessionId,
      p_profile_id: userId,
      p_reason: reason,
    }),
    "reverse_selfeval_credit",
  );
}

export async function consumeCredit(
  db: Db,
  userId: string,
  sessionId: string,
  reason: string,
  // 같은 요청에서 이미 판정했으면 그 값을 넘긴다.
  basis?: UsageBasis,
): Promise<unknown> {
  // 기관 이용권이면 기관 한도에서 (selfeval_session, sessionId) 당 한 번만 센다. 원장은 쓰지 않는다.
  if ((basis ?? (await readChargeBasis(db, userId))) === "tenant") {
    return consumeTenantUsage(db, userId, "selfeval", {
      kind: "selfeval_session",
      id: sessionId,
    });
  }
  return rpcData(
    await db.rpc("consume_selfeval_credit", {
      p_session_id: sessionId,
      p_profile_id: userId,
      p_reason: reason,
    }),
    "consume_selfeval_credit",
  );
}

export async function claimStep(
  db: Db,
  userId: string,
  sessionId: string,
  step: ModelStepKey,
  staleSeconds: number,
): Promise<ClaimResult> {
  return interpretClaim(
    rpcData(
      await db.rpc("fn_selfeval_claim_step", {
        p_session_id: sessionId,
        p_profile_id: userId,
        p_step: step,
        p_stale_seconds: staleSeconds,
      }),
      "fn_selfeval_claim_step",
    ),
  );
}

export async function finishStep(
  db: Db,
  userId: string,
  sessionId: string,
  step: ModelStepKey,
  args: FinishStepArgs,
): Promise<boolean> {
  return rpcData(
    await db.rpc("fn_selfeval_finish_step", {
      p_session_id: sessionId,
      p_profile_id: userId,
      p_step: step,
      p_ok: args.ok,
      p_patch: args.patch ?? {},
      p_issues: args.issues ?? [],
      p_extra_attempts: args.extraAttempts ?? 0,
    }),
    "fn_selfeval_finish_step",
  ) as boolean;
}

export async function finalizeSession(
  db: Db,
  userId: string,
  sessionId: string,
  args: FinalizeArgs,
): Promise<unknown> {
  return rpcData(
    await db.rpc("fn_selfeval_finalize", {
      p_session_id: sessionId,
      p_profile_id: userId,
      p_promoted: args.promoted,
      p_sections: args.sections,
      p_char_count: args.charCount,
      p_score: args.score,
    }),
    "fn_selfeval_finalize",
  );
}

// ---------------------------------------------------------------------------
// 분석 저장과 리포트 추가(P4). 모델 단계의 결과는 finishStep RPC 가 쓰고, 아래는 학생이
// 직접 고친 값을 쓰는 경로다.
// ---------------------------------------------------------------------------

/** 학생이 고친 분석을 세션 활동에 저장한다. 출처(analysis_source)는 건드리지 않는다. */
export async function updateSessionActivityAnalysis(
  db: Db,
  userId: string,
  sessionId: string,
  activityRecordId: string,
  analysis: unknown,
): Promise<void> {
  mustHave(
    must(
      await db
        .from("selfeval_session_activities")
        .update({ analysis })
        .eq("session_id", sessionId)
        .eq("profile_id", userId)
        .eq("activity_record_id", activityRecordId)
        .select("activity_record_id")
        .maybeSingle(),
      "selfeval_session_activities 분석 저장 실패",
    ),
    "분석 저장 대상 활동",
  );
}

/** 학생 편집본 같은 리포트를 이력에 추가한다. revision 은 같은 유형의 max+1 이다. */
export async function insertReport(
  db: Db,
  userId: string,
  sessionId: string,
  row: ReportInsert,
): Promise<ReportRow> {
  // (session_id, report_type, revision) 유니크라 동시 요청이 같은 revision 을 잡으면 한쪽이
  // 23505 로 진다. 한 번만 다시 읽어 시도한다.
  for (let attempt = 0; ; attempt++) {
    const last = must(
      await db
        .from("selfeval_reports")
        .select("revision")
        .eq("session_id", sessionId)
        .eq("profile_id", userId)
        .eq("report_type", row.report_type)
        .order("revision", { ascending: false })
        .limit(1)
        .maybeSingle(),
      "selfeval_reports revision 조회 실패",
    ) as { revision: number } | null;
    const { data, error } = await db
      .from("selfeval_reports")
      .insert({
        ...row,
        session_id: sessionId,
        profile_id: userId,
        revision: (last?.revision ?? 0) + 1,
      })
      .select(REPORT_COLUMNS)
      .single();
    if (error?.code === PG_UNIQUE_VIOLATION && attempt === 0) continue;
    if (error) throw new Error(`selfeval_reports 저장 실패: ${error.message}`);
    return data as ReportRow;
  }
}
