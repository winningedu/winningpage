// 회원이 이용권을 기관 한도로 쓰는지 개인 이용권으로 쓰는지 답하는 한 곳.
// 지금은 배포 사이트만 본다. 회원과 기관을 읽어 답하게 되어도 부르는 쪽은 그대로다.
// 판정에 실패하면 던진다. 통과시키거나 개인 이용권으로 넘기지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isSchoolmentorSite } from "#api/_lib/site.js";
import type { TenantUsageSource } from "#api/_lib/tenantUsage.js";
import type { UsageBasis } from "#api/_lib/types.js";

/** 지금 어디서 차감하나. 진입, 남은 횟수, 새 차감이 따른다. */
export async function readChargeBasis(
  _db: SupabaseClient,
  _userId: string,
): Promise<UsageBasis> {
  return isSchoolmentorSite() ? "tenant" : "personal";
}

/** 이 작업은 이미 어디서 차감했나. 환불, 저장, 이미 센 작업 확인이 따른다. 센 적이 없으면 지금 기준이다. */
export async function readChargedBasis(
  _db: SupabaseClient,
  _userId: string,
  _source: TenantUsageSource,
): Promise<UsageBasis> {
  return isSchoolmentorSite() ? "tenant" : "personal";
}
