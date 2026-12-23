// 성장설계 설문 진입 이용권 읽기. 기관 이용권이면 기관 설정과 기관 한도로, 개인 이용권이면 이용권과 회차 요약으로 읽는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import type { surveyEntitlementSchema } from "@winning/shared/growth/survey.js";
import type { z } from "zod";
import {
  findProgramAccessRow,
  hasPaidServiceAccess,
  readQuotaSnapshot,
  SERVICE_CONFIGS,
} from "#api/_lib/serviceAccess.js";
import {
  readTenantQuota,
  readTenantUsage,
  tenantEntryAccess,
} from "#api/_lib/tenantUsage.js";
import { readChargeBasis } from "#api/_lib/usageBasis.js";

export type SurveyEntitlement = z.output<typeof surveyEntitlementSchema>;

export async function readEntitlement(
  supabaseAdmin: SupabaseClient,
  userId: string,
): Promise<SurveyEntitlement> {
  const config = SERVICE_CONFIGS.growth;
  if (!config) throw new Error("SERVICE_CONFIGS.growth 가 없습니다.");
  // 기관 이용권이면 기관 설정과 기관 한도로 읽는다. tenantReason 은 한도 소진(month_cap, term_cap)도 담는다.
  const basis = await readChargeBasis(supabaseAdmin, userId);
  if (basis === "tenant") {
    const tenant = await readTenantUsage(supabaseAdmin, userId, "growth");
    const quota = readTenantQuota(tenant);
    return {
      hasAccess: tenantEntryAccess(tenant).allowed,
      quotaTotal: quota.quotaTotal,
      quotaRemaining: quota.quotaRemaining,
      planEndsAt: quota.planEndsAt,
      planLabel: quota.planLabel,
      tenantReason: tenant.denyReason,
    };
  }
  // 회차 정보는 이용권 판정과 따로 정해지므로 함께 시작한다. 안내용이라 못 읽어도 진입을 막지 않는다(performance/bootstrap 과 같은 취급).
  const quotaRead = startEarly(
    (async () => {
      try {
        return await readQuotaSnapshot(
          supabaseAdmin,
          userId,
          await findProgramAccessRow(supabaseAdmin, userId, config),
        );
      } catch (quotaError) {
        console.error("growth/survey quota 조회 실패(무시):", quotaError);
        return await readQuotaSnapshot(supabaseAdmin, userId, null);
      }
    })(),
  );
  const { allowed } = await hasPaidServiceAccess(
    supabaseAdmin,
    userId,
    config,
    basis,
  );
  const quota = await quotaRead;
  return {
    hasAccess: allowed,
    quotaTotal: quota.quotaTotal,
    quotaRemaining: quota.quotaRemaining,
    planEndsAt: quota.planEndsAt,
    planLabel: quota.planLabel,
  };
}
