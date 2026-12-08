// 리포트 보기 왼쪽 요약 칸의 내용. 이미 있는 값만 담고, 없는 값은 짝을 만들지 않는다.
// 머리 숫자는 학생 본문이 머리에 보이는 값과 같은 값만 쓴다.

import { normalizeScore } from "@/components/performance/step5/EvaluationReportModal";
import type { ReportView } from "../../../../shared/console/coaching/report.js";
import type { ListedRow, SummaryNote } from "./types";

function headlineNotes(data: ReportView): SummaryNote[] {
  if (data.service === "performance" && data.evaluation) {
    const score = normalizeScore(data.evaluation.score);
    const summary = data.evaluation.summary.trim();
    return [
      ...(score !== null
        ? [
            {
              label: "평가 점수",
              value: String(score),
              unit: "/100",
              headline: true,
            },
          ]
        : []),
      ...(summary !== "" ? [{ label: "한 줄 평", value: summary }] : []),
    ];
  }
  return [];
}

export function buildNotes(
  data: ReportView | undefined,
  row: ListedRow | undefined,
): SummaryNote[] {
  return [
    ...(data ? headlineNotes(data) : []),
    ...(row?.facts.filter((f) => f.value !== "") ?? []),
  ];
}
