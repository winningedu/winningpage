// 수행평가 주제 추천의 차감과 한도 선차단에서 기관 이용권만 갈라지는 부분.
// 개인 이용권은 consume_performance_credit RPC 와 program_access 를 그대로 쓰고 여기서 아무것도 읽지 않는다.
// 기관 이용권이면 기관 한도에서 (performance_session, sessionId) 당 한 번만 센다(원장 없음).

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkTenantStart,
  consumeTenantUsage,
  readTenantQuota,
  readTenantUsage,
  type TenantDenyReason,
} from "#api/_lib/tenantUsage.js";
import type { UsageBasis } from "#api/_lib/types.js";
import { readChargeBasis, readChargedBasis } from "#api/_lib/usageBasis.js";

const PROGRAM_KEY = "suhaeng";

/**
 * consume_performance_credit 과 같은 `{ data, error }` 모양을 돌려준다. data.status 어휘도 같고
 * (charged, already_charged, quota_exhausted, no_entitlement, entitlement_expired)
 * 기관 이용권만 거부 사유 tenantReason 이 더 있다.
 */
export async function consumePerformanceCredit(
  db: SupabaseClient,
  userId: string,
  sessionId: string,
  reason: string,
  basis?: UsageBasis,
): Promise<{ data: unknown; error: { message: string } | null }> {
  if ((basis ?? (await readChargeBasis(db, userId))) !== "tenant") {
    return db.rpc("consume_performance_credit", {
      p_session_id: sessionId,
      p_profile_id: userId,
      p_reason: reason,
    });
  }
  try {
    const mapped = await consumeTenantUsage(db, userId, PROGRAM_KEY, {
      kind: "performance_session",
      id: sessionId,
    });
    const quota = readTenantQuota(
      await readTenantUsage(db, userId, PROGRAM_KEY),
    );
    return {
      data: {
        ...mapped,
        quota_remaining: quota.quotaRemaining,
        plan_ends_at: quota.planEndsAt,
      },
      error: null,
    };
  } catch (e) {
    return { data: null, error: { message: String((e as Error).message) } };
  }
}

/**
 * 기관 이용권에서 새 세션이 한도에 걸렸는지 모델 호출 전에 본다. 이미 센 세션은 한도여도 이어서 한다.
 * 막히면 사유와 다시 열리는 날, 아니면 null. 진입 게이트 거부(catch_all 등)는 앞 게이트 몫이라 null 이다.
 */
export async function performanceCapDenial(
  db: SupabaseClient,
  userId: string,
  sessionId: string,
  basis?: UsageBasis,
): Promise<{
  tenantReason: TenantDenyReason;
  planEndsAt: string | null;
} | null> {
  const charged =
    basis ??
    (await readChargedBasis(db, userId, {
      kind: "performance_session",
      id: sessionId,
    }));
  if (charged !== "tenant") return null;
  const denied = await checkTenantStart(db, userId, PROGRAM_KEY, {
    kind: "performance_session",
    id: sessionId,
  });
  if (denied !== "month_cap" && denied !== "term_cap") return null;
  const quota = readTenantQuota(await readTenantUsage(db, userId, PROGRAM_KEY));
  return { tenantReason: denied, planEndsAt: quota.planEndsAt };
}

/**
 * 이미 센 세션 id 집합. 개인 이용권은 performance_credit_ledger, 기관 이용권은 원장이 없어
 * tenant_usage_events 의 (performance_session, session id) 행이 "센 세션"의 정본이다.
 */
export async function chargedPerformanceSessionIds(
  db: SupabaseClient,
  userId: string,
  sessionIds: string[],
  basis?: UsageBasis,
): Promise<Set<string>> {
  if (!sessionIds.length) return new Set();
  // 세션마다 차감한 곳이 다를 수 있어 세션별로 묻고, 곳마다 해당 원장을 읽는다.
  const bases = await Promise.all(
    sessionIds.map(
      async (id) =>
        basis ??
        (await readChargedBasis(db, userId, {
          kind: "performance_session",
          id,
        })),
    ),
  );
  const idsOn = (target: UsageBasis) =>
    sessionIds.filter((_, i) => bases[i] === target);
  const [personal, tenant] = await Promise.all([
    readLedgerSessionIds(db, userId, idsOn("personal")),
    readTenantSessionIds(db, userId, idsOn("tenant")),
  ]);
  return new Set([...personal, ...tenant]);
}

async function readLedgerSessionIds(
  db: SupabaseClient,
  userId: string,
  sessionIds: string[],
): Promise<string[]> {
  if (!sessionIds.length) return [];
  const { data, error } = await db
    .from("performance_credit_ledger")
    .select("session_id")
    .eq("profile_id", userId)
    .in("session_id", sessionIds);
  if (error) throw new Error(`회차 원장 조회 실패: ${error.message}`);
  return (data || []).map((row) => row.session_id as string);
}

async function readTenantSessionIds(
  db: SupabaseClient,
  userId: string,
  sessionIds: string[],
): Promise<string[]> {
  if (!sessionIds.length) return [];
  const { data, error } = await db
    .from("tenant_usage_events")
    .select("source_id")
    .eq("profile_id", userId)
    .eq("source_kind", "performance_session")
    .in("source_id", sessionIds);
  if (error) throw new Error(`기관 사용 기록 조회 실패: ${error.message}`);
  return (data || []).map((row) => row.source_id as string);
}
