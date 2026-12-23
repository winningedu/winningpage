// 본사 대시보드 기관 현황(계획 4번 A1, A2, A3, A4, A6). 수치는 DB 함수 fn_hq_tenant_overview 와
// fn_hq_tenant_students 가 정본이고(Q9 학생 수 규칙, 기본 제외 Q3), 목표 실행률은 콘솔과 같은 goalRate.ts 계산을 쓴다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@winning/core/db/database.types.js";
import type { hqTenantRowSchema } from "@winning/shared/hq-dashboard/contract.js";
import type { z } from "zod";
import { loadGoalStatus } from "#api/_lib/console/goalStatus.js";
import { fetchAllRows } from "#api/_lib/console/paging.js";

export type ContractStatus =
  | "trial"
  | "none"
  | "upcoming"
  | "active"
  | "ending_soon"
  | "grace"
  | "expired";

export type TenantOverviewRow = Omit<
  z.output<typeof hqTenantRowSchema>,
  "goalRateAverage" | "goalUserCount"
>;

type DbOverviewRow = Pick<
  Database["public"]["Functions"]["fn_hq_tenant_overview"]["Returns"][number],
  | "tenant_id"
  | "name"
  | "region"
  | "org_type"
  | "student_count"
  | "student_without_enrollment_count"
  | "teacher_count"
> & {
  contract_start_date: string | null;
  contract_end_date: string | null;
  grace_end: string | null;
  trial_start_date: string | null;
  trial_end_date: string | null;
  contract_status: ContractStatus;
  last_activity_at: string | null;
};

export interface TenantSummary {
  tenantCount: number;
  studentCount: number;
  studentWithoutEnrollmentCount: number;
  teacherCount: number;
  contracts: {
    trial: number;
    none: number;
    upcoming: number;
    active: number;
    endingSoon: number;
    grace: number;
    expired: number;
  };
}

export interface TenantGoal {
  /** 목표관리 학생의 주간 달성율 평균(반올림). 달성율이 있는 학생이 없으면 null. */
  average: number | null;
  /** 목표관리를 쓰는 학생 수(goal_students 행). */
  userCount: number;
}

/** PostgREST 는 timestamptz 를 +00:00 로 주므로 ISO Z 로 맞춘다. */
function toIsoZ(value: string | null): string | null {
  return value ? new Date(value).toISOString() : null;
}

export async function loadTenantOverview(
  admin: SupabaseClient,
  includeInternal: boolean,
): Promise<TenantOverviewRow[]> {
  const rows = await fetchAllRows((from, to) =>
    admin
      .rpc("fn_hq_tenant_overview", { p_include_internal: includeInternal })
      .order("name")
      .order("tenant_id")
      .range(from, to),
  );
  return (rows as DbOverviewRow[]).map((row) => ({
    tenantId: row.tenant_id,
    name: row.name,
    region: row.region,
    orgType: row.org_type,
    contractStartDate: row.contract_start_date,
    contractEndDate: row.contract_end_date,
    graceEnd: row.grace_end,
    trialStartDate: row.trial_start_date,
    trialEndDate: row.trial_end_date,
    contractStatus: row.contract_status,
    studentCount: row.student_count,
    studentWithoutEnrollmentCount: row.student_without_enrollment_count,
    teacherCount: row.teacher_count,
    lastActivityAt: toIsoZ(row.last_activity_at),
  }));
}

const CONTRACT_KEYS: Record<ContractStatus, keyof TenantSummary["contracts"]> =
  {
    trial: "trial",
    none: "none",
    upcoming: "upcoming",
    active: "active",
    ending_soon: "endingSoon",
    grace: "grace",
    expired: "expired",
  };

export function summarizeTenants(rows: TenantOverviewRow[]): TenantSummary {
  const contracts = {
    trial: 0,
    none: 0,
    upcoming: 0,
    active: 0,
    endingSoon: 0,
    grace: 0,
    expired: 0,
  };
  let studentCount = 0;
  let studentWithoutEnrollmentCount = 0;
  let teacherCount = 0;
  for (const row of rows) {
    contracts[CONTRACT_KEYS[row.contractStatus]] += 1;
    studentCount += row.studentCount;
    studentWithoutEnrollmentCount += row.studentWithoutEnrollmentCount;
    teacherCount += row.teacherCount;
  }
  return {
    tenantCount: rows.length,
    studentCount,
    studentWithoutEnrollmentCount,
    teacherCount,
    contracts,
  };
}

const GOAL_CHUNK = 100;

/**
 * 기관별 목표 실행률 평균. 콘솔 대시보드(console/dashboard.ts)와 같은 계산이다: 학생별 weeklyRate 를
 * loadGoalStatus 로 구하고 null(목표 설정일 없음)은 뺀다(결정 62). 100명 묶음을 동시에 읽는다.
 */
export async function loadTenantGoals(
  admin: SupabaseClient,
  includeInternal: boolean,
): Promise<Map<string, TenantGoal>> {
  const students = await fetchAllRows<{
    tenant_id: string;
    profile_id: string;
  }>((from, to) =>
    admin
      .rpc("fn_hq_tenant_students", { p_include_internal: includeInternal })
      .order("tenant_id")
      .order("profile_id")
      .range(from, to),
  );
  const ids = [...new Set(students.map((s) => s.profile_id))];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += GOAL_CHUNK)
    chunks.push(ids.slice(i, i + GOAL_CHUNK));
  const statuses = await Promise.all(
    chunks.map((chunk) => loadGoalStatus(admin, chunk)),
  );
  const rateOf = new Map<string, number | null>();
  for (const status of statuses)
    for (const [id, goal] of status) rateOf.set(id, goal.weeklyRate);

  const byTenant = new Map<string, { rates: number[]; userCount: number }>();
  for (const s of students) {
    if (!rateOf.has(s.profile_id)) continue;
    const entry = byTenant.get(s.tenant_id) ?? { rates: [], userCount: 0 };
    entry.userCount += 1;
    const rate = rateOf.get(s.profile_id);
    if (rate !== null && rate !== undefined) entry.rates.push(rate);
    byTenant.set(s.tenant_id, entry);
  }
  const result = new Map<string, TenantGoal>();
  for (const [tenantId, { rates, userCount }] of byTenant) {
    result.set(tenantId, {
      average:
        rates.length > 0
          ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)
          : null,
      userCount,
    });
  }
  return result;
}
