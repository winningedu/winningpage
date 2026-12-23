// 리포트 보기 왼쪽 요약 칸의 내용. 이미 있는 값만 담고, 없는 값은 짝을 만들지 않는다.
// 머리 숫자는 학생 본문이 머리에 보이는 값과 같은 값만 쓴다.

import type { ReportView } from "@winning/shared/console/coaching/report.js";
import type { GrowthReport as GoalMonthlyReport } from "@/components/goal/report/GrowthReportBody";
import { normalizeNarrative } from "@/components/growth/report/reportLogic";
import { normalizeScore } from "@/components/performance/step5/EvaluationReportModal";
import { SUBMISSION_LABELS } from "@/lib/inquiry/labels";
import type { SummaryNote } from "@/pages/console/coaching/types";

function headlineNotes(data: ReportView): SummaryNote[] {
  if (data.service === "performance" && data.evaluation) {
    const score = normalizeScore(data.evaluation.score);
    // 한 줄 평은 본문 맨 위 총평과 같은 글이라 왼쪽에는 두지 않는다.
    return score !== null
      ? [
          {
            label: "평가 점수",
            value: String(score),
            unit: "/ 100",
            headline: true,
          },
        ]
      : [];
  }
  if (data.service === "inquiry" && data.evaluation) {
    // 본문 '먼저 고칠 것' 표의 첫 건이 할 일이다. 없거나 비면 놓지 않는다.
    const firstFix = data.evaluation.fixFirst[0]?.action.trim() ?? "";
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
      ...(firstFix !== "" ? [{ label: "먼저 고칠 것", value: firstFix }] : []),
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

// 머리 숫자와 같은 점수를 다시 적은 줄 정보다. 이름에 '점수'가 든 줄은 반올림한 값이라 달라도 같은 사실이고,
// 이름이 달라도 값이 점수 하나(예: "80", "80점")이고 머리 숫자와 같은 수면 같은 사실이다.
export function repeatsHeadline(
  fact: { label: string; value: string },
  headline: SummaryNote | undefined,
) {
  if (headline === undefined) return false;
  if (fact.label.includes("점수")) return true;
  const match = /^\s*(\d+(?:\.\d+)?)\s*점?\s*$/.exec(fact.value);
  return match !== null && Number(match[1]) === Number(headline.value);
}

export function buildNotes(
  data: ReportView | null | undefined,
  title: string,
): SummaryNote[] {
  // 줄 정보는 머리글 한 줄에 이미 있어 요약에는 넣지 않는다. 머리글 제목과 똑같은 값도 뺀다.
  return (data ? headlineNotes(data) : []).filter(
    (note) => note.value !== title,
  );
}
