// 리포트 보기 왼쪽 요약 칸의 내용. 이미 있는 값만 담고, 없는 값은 짝을 만들지 않는다.
// 머리 숫자는 학생 본문이 머리에 보이는 값과 같은 값만 쓴다.

import type { GrowthReport as GoalMonthlyReport } from "@/components/goal/report/GrowthReportBody";
import { normalizeNarrative } from "@/components/growth/report/reportLogic";
import { normalizeScore } from "@/components/performance/step5/EvaluationReportModal";
import { SUBMISSION_LABELS } from "@/lib/inquiry/labels";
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
  if (data.service === "inquiry" && data.evaluation) {
    return [
      {
        label: "총점",
        value: String(data.evaluation.total),
        unit: "/ 100",
        headline: true,
      },
      {
        label: "제출 판정",
        value: SUBMISSION_LABELS[data.evaluation.label],
      },
    ];
  }
  if (data.service === "growth") {
    // 본문 첫 카드와 같은 읽기(normalizeNarrative)라 본문이 그리지 않는 대주제는 여기도 없다.
    const narrative = normalizeNarrative(data.report.narrative);
    return narrative
      ? [{ label: "이 학생의 대주제", value: narrative.theme }]
      : [];
  }
  if (data.service === "goal") {
    // 서버가 월별 리포트 모양으로 조립해 보낸다(ReportViewer 의 본문 캐스트와 같다).
    const { kpis } = (data.report as unknown as GoalMonthlyReport).hero;
    return kpis
      .flatMap((k) =>
        typeof k.value === "string" || typeof k.value === "number"
          ? [{ label: k.label, value: String(k.value) }]
          : [],
      )
      .slice(0, 2)
      .map((note, i) => ({ ...note, headline: i === 0 }));
  }
  return [];
}

export function buildNotes(
  data: ReportView | null | undefined,
  row: ListedRow | undefined,
): SummaryNote[] {
  return [
    ...(data ? headlineNotes(data) : []),
    ...(row?.facts.filter((f) => f.value !== "") ?? []),
  ];
}
