// MY서비스가 그 사람에게 보여 주는 완료 리포트. 목록(my-services)과 리포트 열기(report)가 같은 판정을 쓴다.

import { filterParentVisible } from "#api/_lib/premium/parentView.js";
import { loadCompletedReports } from "#api/_lib/premium/serviceProgress.js";
import type { Db } from "#api/_lib/types.js";

/** 최신순. parentId 가 있으면 학부모가 볼 수 있는 기간의 것만이다. 지금의 열람 동의는 부르는 쪽이 먼저 본다. */
export async function loadViewableReports(
  db: Db,
  studentId: string,
  parentId: string | null,
) {
  const reports = await loadCompletedReports(db, studentId);
  if (!parentId) return reports;
  const now = new Date().toISOString();
  return filterParentVisible(db, parentId, studentId, reports, (r) => {
    // 자기평가 본문은 세션 기간 밖의 활동, 진단, 목표 대학까지 모아 만들어 처음부터의 열람이 필요하다.
    if (r.service === "selfeval") {
      return { from: new Date(0).toISOString(), to: now };
    }
    // 완료 시각(앱 시계)이 생성 시각(DB 시계)보다 이를 수 있어 앞뒤를 맞춘다.
    const [from, to] =
      Date.parse(r.createdAt) <= Date.parse(r.completedAt)
        ? [r.createdAt, r.completedAt]
        : [r.completedAt, r.createdAt];
    return { from, to };
  });
}
