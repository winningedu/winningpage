import { formatDate } from "@winning/core/time/format.js";
import type { QuotaSnapshot } from "@winning/shared/program-quota/contract.js";

// 이용권 부여 직후 회차 현황을 한 문장으로 만든다. growth, inquiry, selfeval 부여 다이얼로그가 쓴다.
// 부여 행이 있는 상태에서 quotaTotal 이 null 이면 회차 무제한, planEndsAt 이 null 이면 기간 무제한이다.
// quotaUsed 까지 null 이면 서버가 현황을 못 읽은 것(packages/shared/program-quota/contract.ts)이라 무제한으로 단정하지 않는다.
export function grantResultText(quota: QuotaSnapshot): string {
  if (quota.quotaUsed === null) {
    return "부여했습니다. 이용권 현황은 확인하지 못했습니다.";
  }
  const sessions =
    quota.quotaTotal === null || quota.quotaRemaining === null
      ? "무제한"
      : `${quota.quotaRemaining}/${quota.quotaTotal}회`;
  const period = quota.planEndsAt
    ? `${formatDate(quota.planEndsAt)}까지`
    : "무제한";
  const label = quota.planLabel ? `, 이용권 ${quota.planLabel}` : "";
  return `부여했습니다. 남은 회차 ${sessions}, 이용 기간 ${period}${label}.`;
}
