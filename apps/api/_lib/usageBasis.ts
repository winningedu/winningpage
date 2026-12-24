// 회원이 이용권을 기관 한도로 쓰는지 개인 이용권으로 쓰는지 답하는 한 곳.
// 스쿨멘토는 늘 기관 한도다. 위닝은 프리미엄 이용 기간 안이면 기관 한도, 아니면 개인 이용권이다.
// 판정에 실패하면 던진다. 통과시키거나 개인 이용권으로 넘기지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isSchoolmentorSite } from "#api/_lib/site.js";
import type { TenantUsageSource } from "#api/_lib/tenantUsage.js";
import type { UsageBasis } from "#api/_lib/types.js";

// 개인 차감 원장 id 를 작업 행에 적는 표.
const LEDGER_COLUMN_TABLES = {
  growth_report: "growth_reports",
  selfeval_session: "selfeval_sessions",
  inquiry_session: "inquiry_sessions",
} as const;

/** 이 사이트는 늘 기관 한도로만 센다. 개인 차감이 없다. */
export function isTenantOnlySite(): boolean {
  return isSchoolmentorSite();
}

/** 지금 어디서 차감하나. 진입, 남은 횟수, 새 차감이 따른다. */
export async function readChargeBasis(
  db: SupabaseClient,
  userId: string,
): Promise<UsageBasis> {
  if (isTenantOnlySite()) return "tenant";
  // 기간 계산은 DB 함수 하나가 정본이다. 날짜를 여기서 다시 셈하지 않는다.
  const { data, error } = await db.rpc("fn_premium_in_period", {
    p_student: userId,
  });
  if (error) throw new Error(`프리미엄 이용 기간 조회 실패: ${error.message}`);
  return data === true ? "tenant" : "personal";
}

/** 이 작업은 이미 어디서 차감했나. 환불, 저장, 이미 센 작업 확인이 따른다. 센 적이 없으면 지금 기준이다. */
export async function readChargedBasis(
  db: SupabaseClient,
  userId: string,
  source: TenantUsageSource,
): Promise<UsageBasis> {
  if (isTenantOnlySite()) return "tenant";
  const recorded =
    source.kind === "diagnosis_attempt"
      ? await readDiagnosisBasis(db, userId, source.id)
      : await readRecordedBasis(db, userId, source.kind, source.id);
  return recorded ?? readChargeBasis(db, userId);
}

// 학습진단은 시도 행의 kind 가 어디서 셌는지를 갖는다.
async function readDiagnosisBasis(
  db: SupabaseClient,
  userId: string,
  attemptId: string,
): Promise<UsageBasis | null> {
  const { data, error } = await db
    .from("diagnosis_attempts")
    .select("kind")
    .eq("id", attemptId)
    .eq("profile_id", userId)
    .maybeSingle();
  if (error) throw new Error(`학습진단 시도 조회 실패: ${error.message}`);
  if (!data) return null;
  return data.kind === "tenant" ? "tenant" : "personal";
}

async function readRecordedBasis(
  db: SupabaseClient,
  userId: string,
  kind: Exclude<TenantUsageSource["kind"], "diagnosis_attempt">,
  id: string,
): Promise<UsageBasis | null> {
  const personal =
    kind === "performance_session"
      ? await hasLedgerCharge(db, userId, id)
      : await hasRowCharge(db, userId, LEDGER_COLUMN_TABLES[kind], id);
  if (personal) return "personal";

  const { data, error } = await db
    .from("tenant_usage_events")
    .select("id")
    .eq("profile_id", userId)
    .eq("source_kind", kind)
    .eq("source_id", id)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`기관 사용 기록 조회 실패: ${error.message}`);
  return data ? "tenant" : null;
}

// 수행평가 차감은 되돌리는 경로가 없어 원장 행이 있으면 센 것이다(되돌림 행은 session_id 가 없다).
async function hasLedgerCharge(
  db: SupabaseClient,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from("performance_credit_ledger")
    .select("session_id")
    .eq("profile_id", userId)
    .eq("session_id", sessionId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`회차 원장 조회 실패: ${error.message}`);
  return data !== null;
}

async function hasRowCharge(
  db: SupabaseClient,
  userId: string,
  table: string,
  id: string,
): Promise<boolean> {
  const { data, error } = await db
    .from(table)
    .select("ledger_id, ledger_reversed_at")
    .eq("id", id)
    .eq("profile_id", userId)
    .maybeSingle();
  if (error) throw new Error(`${table} 차감 기록 조회 실패: ${error.message}`);
  return Boolean(data?.ledger_id) && !data?.ledger_reversed_at;
}
