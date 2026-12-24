// api/growth/report 가 쓰는 얇은 DB 계층. 판단 로직은 reportBody, stepState, context 에 있다.

import { startEarly } from "@winning/core/concurrency/startEarly.js";
import { must, mustHave } from "#api/_lib/db/must.js";
import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";
import {
  CUT_SCREENING_CATEGORIES,
  normalizeUniversityKey,
} from "#api/_lib/growth/report/admissionCut.js";
import {
  type ActivityRecordRow,
  type AdmissionRow,
  buildReportContext,
  type PreviousReportRow,
  type ReportRow,
  type StudentProfileRow,
  UNIVERSITY_TARGET_MAX,
  universityTargets,
} from "#api/_lib/growth/report/context.js";
import {
  interpretTerminate,
  type StoredRow,
  type TerminateOutcome,
} from "#api/_lib/growth/report/reportBody.js";
import { interpretClaim } from "#api/_lib/growth/report/stepState.js";
import type {
  CarriedItem,
  ClaimResult,
  Completion,
  ReportContext,
  StepNumber,
} from "#api/_lib/growth/report/types.js";
import type { ValidationIssue } from "#api/_lib/growth/types.js";
import {
  consumeTenantUsage,
  type TenantDenyReason,
} from "#api/_lib/tenantUsage.js";
import type { Db, UsageBasis } from "#api/_lib/types.js";
import { readChargeBasis, readChargedBasis } from "#api/_lib/usageBasis.js";

export type ReportDbRow = ReportRow &
  StoredRow & {
    status: "draft" | "in_progress" | "completed" | "archived";
    current_step: number;
    ledger_id: string | null;
    ledger_reversed_at: string | null;
  };

export interface CompleteOutcome {
  ok: boolean;
  reason: string;
  issuedAt?: string;
  planItemCount?: number;
}

/** 직전 완료 회차(issued_at 최신 1건). */
type PreviousCompleted = Awaited<ReturnType<typeof loadPreviousCompleted>>;

const REPORT_COLUMNS =
  "id, profile_id, status, current_step, track, survey_answers, activity_ids, grade_inputs, narrative_theme, grade_subthemes, stage, axis_scores, consistency, sections, signals, step_state, ledger_id, ledger_reversed_at, created_at";

export async function loadReportRow(
  db: Db,
  userId: string,
  reportId: string,
): Promise<ReportDbRow | null> {
  const data = must(
    await db
      .from("growth_reports")
      .select(REPORT_COLUMNS)
      .eq("id", reportId)
      .eq("profile_id", userId)
      .maybeSingle(),
    "growth_reports 조회 실패",
  );
  return (data as ReportDbRow | null) ?? null;
}

const ACTIVITY_COLUMNS =
  "id, source_program, status, grade_label, semester, subject_group, subject, topic, concept, method, result, limitation";

export async function loadPreviousCompleted(db: Db, userId: string) {
  const rows = must(
    await db
      .from("growth_reports")
      .select("id, narrative_theme, issued_at, survey_answers")
      .eq("profile_id", userId)
      .eq("status", "completed")
      .not("issued_at", "is", null)
      .order("issued_at", { ascending: false })
      .limit(1),
    "직전 회차 조회 실패",
  ) as {
    id: string;
    narrative_theme: string | null;
    issued_at: string;
    survey_answers: unknown;
  }[];
  return rows[0] ?? null;
}

export async function loadPreviousReportId(
  db: Db,
  userId: string,
): Promise<string | null> {
  return (await loadPreviousCompleted(db, userId))?.id ?? null;
}

const ADMISSION_COLUMNS =
  "university_name, department_name, result_year, main_track, grade_50, grade_70, screening_category";
/** PostgREST 기본 응답 상한(1000행)에 맞춘 페이지 크기. */
export const ADMISSION_PAGE_SIZE = SUPABASE_PAGE_ROWS;
const ADMISSION_PAGE_MAX = 20;

/**
 * 희망 대학의 입결 행. 대학은 정규화 키(university_key)로 찾고 학과 매칭은 context 가 한다.
 * 컷 규칙(일반, 추천형 전형에 grade_50 또는 grade_70 이 있는 행)에 맞는 행만 읽는다.
 */
export async function loadAdmissionRows(
  db: Db,
  targets: ReturnType<typeof universityTargets>,
): Promise<AdmissionRow[]> {
  if (targets.every((t) => t.departmentName === null)) return [];
  // 조회 대상 대학은 희망 대학 상한과 같게 자른다. 호출부가 더 넘겨도 읽는 양은 같다.
  const universityKeys = [
    ...new Set(targets.map((t) => normalizeUniversityKey(t.universityName))),
  ].slice(0, UNIVERSITY_TARGET_MAX);
  if (universityKeys.length === 0) return [];
  const rows: AdmissionRow[] = [];
  for (let page = 0; page < ADMISSION_PAGE_MAX; page += 1) {
    const from = page * ADMISSION_PAGE_SIZE;
    const chunk = must(
      await db
        .from("admission_results")
        .select(ADMISSION_COLUMNS)
        .in("university_key", universityKeys)
        .in("screening_category", [...CUT_SCREENING_CATEGORIES])
        .eq("is_active", true)
        .or("grade_50.not.is.null,grade_70.not.is.null")
        .order("id", { ascending: true })
        .range(from, from + ADMISSION_PAGE_SIZE - 1),
      "admission_results 조회 실패",
    ) as unknown as AdmissionRow[];
    rows.push(...chunk);
    if (chunk.length < ADMISSION_PAGE_SIZE) break;
    if (page === ADMISSION_PAGE_MAX - 1) {
      console.warn(
        `[growth/report] admission_results 가 ${ADMISSION_PAGE_MAX}페이지 상한에 닿아 일부 행을 읽지 않았습니다.`,
      );
    }
  }
  return rows;
}

export async function loadContextInputs(
  db: Db,
  userId: string,
  row: ReportDbRow,
  nowIso: string,
  /** 이미 시작한 직전 완료 회차 읽기. 없으면 여기서 시작한다(8단계가 같은 읽기를 함께 쓴다). */
  previous: Promise<PreviousCompleted> = startEarly(
    loadPreviousCompleted(db, userId),
  ),
): Promise<ReportContext> {
  // 활동, 프로필, 직전 완료 회차는 서로 기다릴 필요가 없어 함께 시작하고, 결과는 읽던 순서대로 본다.
  // 입결은 프로필의 희망 대학이 필요해 프로필 뒤에 읽는다.
  const activitiesRead =
    row.activity_ids.length === 0
      ? null
      : startEarly(
          db
            .from("activity_records")
            .select(ACTIVITY_COLUMNS)
            .eq("profile_id", userId)
            .in("id", row.activity_ids),
        );
  const profileRead = startEarly(
    db
      .from("student_profiles")
      .select(
        "school_type, admission_year, grade, semester, career, department, universities",
      )
      .eq("profile_id", userId)
      .maybeSingle(),
  );

  const activities = activitiesRead
    ? (must(
        await activitiesRead,
        "activity_records 조회 실패",
      ) as ActivityRecordRow[])
    : [];
  const profile = must(
    await profileRead,
    "student_profiles 조회 실패",
  ) as StudentProfileRow | null;

  const survey =
    typeof row.survey_answers === "object" &&
    row.survey_answers !== null &&
    !Array.isArray(row.survey_answers)
      ? (row.survey_answers as Record<string, unknown>)
      : {};
  const targets = universityTargets(survey, profile);
  const admissionRows = await loadAdmissionRows(db, targets);

  const prev = await previous;
  const previousReport: PreviousReportRow | null = prev
    ? {
        narrative_theme: prev.narrative_theme,
        issued_at: prev.issued_at,
        survey_answers: prev.survey_answers,
      }
    : null;

  return buildReportContext({
    report: row,
    activities,
    profile,
    admissionRows,
    previousReport,
    nowIso,
  });
}

export async function loadCarried(
  db: Db,
  userId: string,
  previousReportId: string | null,
): Promise<CarriedItem[]> {
  if (previousReportId === null) return [];
  return must(
    await db
      .from("growth_plan_items")
      .select(
        "id, report_id, program, title, description, priority, axis, category, period, period_label, deadline",
      )
      .eq("profile_id", userId)
      .eq("report_id", previousReportId)
      .eq("status", "pending")
      .order("sort_order", { ascending: true }),
    "growth_plan_items 조회 실패",
  ) as CarriedItem[];
}

export async function claimStep(
  db: Db,
  userId: string,
  reportId: string,
  step: StepNumber,
): Promise<ClaimResult> {
  return interpretClaim(
    must(
      await db.rpc("fn_growth_claim_step", {
        p_report_id: reportId,
        p_profile_id: userId,
        p_step: step,
      }),
      "fn_growth_claim_step 실패",
    ),
  );
}

/** 선점한 단계를 닫는다. 선점이 다른 요청에 넘어갔으면 false. */
export async function finishStep(
  db: Db,
  userId: string,
  reportId: string,
  step: StepNumber,
  ok: boolean,
  patch: Record<string, unknown>,
  issues: ValidationIssue[],
  extraAttempts: number,
): Promise<boolean> {
  const result = must(
    await db.rpc("fn_growth_finish_step", {
      p_report_id: reportId,
      p_profile_id: userId,
      p_step: step,
      p_ok: ok,
      p_patch: patch,
      p_issues: issues,
      p_extra_attempts: extraAttempts,
    }),
    "fn_growth_finish_step 실패",
  );
  return result === true;
}

export async function completeReport(
  db: Db,
  userId: string,
  reportId: string,
  completion: Completion,
): Promise<CompleteOutcome> {
  const planItems = completion.planRows.map(
    ({ report_id: _r, profile_id: _p, ...rest }) => rest,
  );
  const raw = mustHave(
    must(
      await db.rpc("fn_growth_complete_report", {
        p_report_id: reportId,
        p_profile_id: userId,
        p_sections: completion.sections,
        p_plan_items: planItems,
        p_profile: completion.profile,
      }),
      "fn_growth_complete_report 실패",
    ),
    "fn_growth_complete_report",
  ) as Record<string, unknown>;
  return {
    ok: raw.ok === true,
    reason: typeof raw.reason === "string" ? raw.reason : "unknown",
    ...(typeof raw.issuedAt === "string" && { issuedAt: raw.issuedAt }),
    ...(typeof raw.planItemCount === "number" && {
      planItemCount: raw.planItemCount,
    }),
  };
}

export async function consumeCredit(
  db: Db,
  userId: string,
  reportId: string,
  // 같은 요청에서 이미 판정했으면 그 값을 넘긴다.
  basis?: UsageBasis,
): Promise<{
  status: string;
  charged: boolean;
  tenantReason?: TenantDenyReason | null;
}> {
  // 기관 이용권이면 기관 한도에서 (growth_report, reportId) 당 한 번만 센다. 원장은 쓰지 않는다.
  if ((basis ?? (await readChargeBasis(db, userId))) === "tenant") {
    return consumeTenantUsage(db, userId, "growth", {
      kind: "growth_report",
      id: reportId,
    });
  }
  const raw = mustHave(
    must(
      await db.rpc("consume_growth_credit", {
        p_report_id: reportId,
        p_profile_id: userId,
      }),
      "consume_growth_credit 실패",
    ),
    "consume_growth_credit",
  ) as Record<string, unknown>;
  return {
    status: typeof raw.status === "string" ? raw.status : "unknown",
    charged: raw.charged === true,
  };
}

export async function reverseCredit(
  db: Db,
  userId: string,
  reportId: string,
): Promise<{ status: string; reversed: boolean }> {
  // 기관 이용권으로 센 실행은 실패해도 횟수를 돌려주지 않는다(결정 98.3).
  const basis = await readChargedBasis(db, userId, {
    kind: "growth_report",
    id: reportId,
  });
  if (basis === "tenant") {
    return { status: "tenant_no_reversal", reversed: false };
  }
  const raw = mustHave(
    must(
      await db.rpc("reverse_growth_credit", {
        p_report_id: reportId,
        p_profile_id: userId,
      }),
      "reverse_growth_credit 실패",
    ),
    "reverse_growth_credit",
  ) as Record<string, unknown>;
  return {
    status: typeof raw.status === "string" ? raw.status : "unknown",
    reversed: raw.reversed === true,
  };
}

/**
 * 회차를 archived 로 닫고 step_state.terminal 을 남긴다(fn_growth_terminate_report).
 * 차감을 되돌려야 하는지는 RPC 가 잠금 안에서 판단해 needsReverse 로 돌려준다.
 */
export async function terminateReportRpc(
  db: Db,
  userId: string,
  reportId: string,
  step: StepNumber,
  reason: string,
): Promise<TerminateOutcome> {
  return interpretTerminate(
    mustHave(
      must(
        await db.rpc("fn_growth_terminate_report", {
          p_report_id: reportId,
          p_profile_id: userId,
          p_step: step,
          p_reason: reason,
        }),
        "fn_growth_terminate_report 실패",
      ),
      "fn_growth_terminate_report",
    ),
  );
}
