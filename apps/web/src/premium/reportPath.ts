// 완료한 리포트를 여는 기존 결과 화면의 주소.

import type { PremiumReport } from "@winning/shared/premium/myServices.js";

/** parentOfId 는 학부모가 볼 때의 자녀 id. 학부모용 화면이 없는 서비스는 null. */
export function reportPath(
  { service, id }: PremiumReport,
  parentOfId: string | undefined,
): string | null {
  if (parentOfId) {
    const child = `/mypage/children/${parentOfId}`;
    switch (service) {
      case "diagnosis":
        return `${child}/report/diagnosis/${id}`;
      case "goal":
        return `${child}/report`;
      case "growth":
        return `${child}/growth/${id}`;
      default:
        return null;
    }
  }
  switch (service) {
    case "diagnosis":
      return `/learning-diagnosis/report/${id}`;
    case "goal":
      return "/app/goal/reports/growth";
    case "growth":
      return `/app/growth/reports/${id}`;
    case "performance":
      return `/app/performance/reports/${id}`;
    case "selfeval":
      return `/app/selfeval/s/${id}/report`;
    case "inquiry":
      return `/app/inquiry/reports/${id}`;
  }
}
