// api/selfeval 핸들러가 함께 쓰는 도메인 problem 과 이용권 보조.

import { ProblemError } from "#api/_lib/hono/problem.js";
import {
  findProgramAccessRow,
  hasPaidServiceAccess,
  type QuotaSnapshot,
  readQuotaSnapshot,
  SERVICE_CONFIGS,
} from "#api/_lib/serviceAccess.js";
import {
  readTenantQuota,
  readTenantUsage,
  type TenantDenyReason,
  tenantReasonOf,
} from "#api/_lib/tenantUsage.js";
import type { Db, UsageBasis } from "#api/_lib/types.js";
import { readChargeBasis } from "#api/_lib/usageBasis.js";

/** Hono 라우트가 던지는 도메인 problem. extra 는 problem 확장 멤버다. */
export function selfevalProblem(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): ProblemError {
  return new ProblemError(status, message, code, extra);
}

/** 진입 판정과 거부 사유. tenantReason 은 기관 이용권에서만 채워진다. */
export async function readSelfevalAccess(
  db: Db,
  userId: string,
  basis?: UsageBasis,
): Promise<{ allowed: boolean; tenantReason: TenantDenyReason | null }> {
  const config = SERVICE_CONFIGS.selfeval;
  if (!config) throw new Error("SERVICE_CONFIGS.selfeval 가 없습니다.");
  const { allowed, reason } = await hasPaidServiceAccess(
    db,
    userId,
    config,
    basis,
  );
  return { allowed, tenantReason: tenantReasonOf(reason) };
}

export async function hasSelfevalAccess(
  db: Db,
  userId: string,
  basis?: UsageBasis,
): Promise<boolean> {
  return (await readSelfevalAccess(db, userId, basis)).allowed;
}

/** 회차 정보. 안내용이라 못 읽어도 진입을 막지 않는다(growth/survey 와 같은 취급). */
export async function readSelfevalQuota(
  db: Db,
  userId: string,
  basis?: UsageBasis,
): Promise<QuotaSnapshot & { capReason?: "month_cap" | "term_cap" | null }> {
  const config = SERVICE_CONFIGS.selfeval;
  if (!config) throw new Error("SERVICE_CONFIGS.selfeval 가 없습니다.");
  const empty = await readQuotaSnapshot(db, userId, null);
  // 기관 이용권이면 기관 한도에서 읽는다. capReason 은 남은 횟수가 0 일 때의 사유다.
  if ((basis ?? (await readChargeBasis(db, userId))) === "tenant") {
    try {
      return readTenantQuota(await readTenantUsage(db, userId, "selfeval"));
    } catch (quotaError) {
      console.error("selfeval 기관 quota 조회 실패(무시):", quotaError);
      return empty;
    }
  }
  try {
    return await readQuotaSnapshot(
      db,
      userId,
      await findProgramAccessRow(db, userId, config),
    );
  } catch (quotaError) {
    console.error("selfeval quota 조회 실패(무시):", quotaError);
    return empty;
  }
}
