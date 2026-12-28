// 저장 리포트를 그리는 화면이 함께 쓰는 규칙. 설계와 결과 중 보일 쪽, 서비스별 본문 최대 폭.

import type {
  ReportHalf,
  ReportView,
} from "@winning/shared/console/coaching/report.js";
import type { ServiceKey } from "@winning/shared/console/coaching.js";

/** 설계와 결과 두 쪽이 있는 서비스면 어느 쪽이 있는지. 나머지 서비스는 null. */
export function reportHalves(data: ReportView | null | undefined) {
  return data?.service === "performance" || data?.service === "inquiry"
    ? { design: data.design !== null, result: data.evaluation !== null }
    : null;
}

/** 고른 쪽이 있으면 그것, 아니면 결과가 먼저다. */
export function shownHalf(
  halves: ReturnType<typeof reportHalves>,
  chosen: ReportHalf | null,
): ReportHalf {
  if (chosen !== null && halves?.[chosen]) return chosen;
  return halves?.result ? "result" : "design";
}

// 글 리포트의 본문 최대 폭. 수행평가는 학생 리포트 창 본문(max-w-282), 심화탐구는 학생 보관함 상세(83.75rem)와 같다.
export const TEXT_REPORT_WIDTH: Partial<Record<ServiceKey, string>> = {
  performance: "max-w-[70.5rem]",
  inquiry: "max-w-[83.75rem]",
};
