import type { ReactNode } from "react";
import GoalCard from "@/components/goal/GoalCard";
import InsightBox from "@/components/goal/InsightBox";
import StatProgressRow from "@/components/goal/report/StatProgressRow";

interface StatRow {
  label: string;
  value: number;
  unit?: string;
}
interface CardTip {
  variant?: string;
  text?: ReactNode;
}

interface CoreItemsCardProps {
  title?: ReactNode;
  rows: StatRow[];
  tip?: CardTip | null | undefined;
}

// Row3 카드① `완료한 핵심 학습 항목` — 주간 1행 / 월간 3행(part-11 §265, part-12 §125 결함9 정정 반영).
export default function CoreItemsCard({
  title,
  rows,
  tip,
}: CoreItemsCardProps) {
  const max = Math.max(...rows.map((row) => row.value), 0.0001);

  return (
    <GoalCard
      tone="neutral"
      className="flex min-h-89.75 flex-col gap-5 px-6 py-6"
    >
      <h3 className="text-app-card-title font-bold text-ink-strong">{title}</h3>
      <div className="flex flex-1 flex-col justify-center gap-3">
        {rows.map((row) => (
          <StatProgressRow
            key={row.label}
            label={row.label}
            value={row.value}
            unit={row.unit}
            max={max}
          />
        ))}
      </div>
      {tip && (
        // InsightBox(다른 UoW 소유)는 undefined 미허용 — "info"는 InsightBox 자체 기본값과 동일
        <InsightBox variant={tip.variant ?? "info"} className="mt-auto">
          {tip.text}
        </InsightBox>
      )}
    </GoalCard>
  );
}
