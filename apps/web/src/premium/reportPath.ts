// MY서비스의 리포트를 여는 주소. 어느 주소도 서비스 화면의 옆 메뉴가 없다.

import type { PremiumReport } from "@winning/shared/premium/myServices.js";

/** parentOfId 는 학부모가 볼 때의 자녀 id. */
export function reportPath(
  { service, id }: PremiumReport,
  parentOfId: string | undefined,
): string {
  const child = `/mypage/children/${parentOfId}`;
  switch (service) {
    case "diagnosis":
      return parentOfId
        ? `${child}/report/diagnosis/${id}`
        : `/learning-diagnosis/report/${id}`;
    case "goal":
      return parentOfId ? `${child}/report` : "/premium/my/reports/goal";
    default: {
      const path = `/premium/my/reports/${service}/${id}`;
      return parentOfId ? `${path}?studentId=${parentOfId}` : path;
    }
  }
}
