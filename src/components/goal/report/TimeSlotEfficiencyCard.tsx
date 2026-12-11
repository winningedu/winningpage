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

interface TimeSlotEfficiencyCardProps {
  title?: ReactNode;
  rows: StatRow[];
  tip?: CardTip | null | undefined;
}

// Row2 카드② `시간대별 학습 효율` — 6개 시간대 리스트(part-11 §252~257). ⚠︎ 시안은 값이 `0h`인
// 행에도 채움 폭이 그려져 있는 결함(결함2)이 있다 — 여기서는 반드시 이 카드 내 최댓값 대비
// 비율로 재계산하므로 0h 행은 항상 완전히 빈 트랙으로 렌더된다(시안 잔여물 제거).
export default function TimeSlotEfficiencyCard({
  title,
  rows,
  tip,
}: TimeSlotEfficiencyCardProps) {
  const max = Math.max(...rows.map((row) => row.value), 0.0001);

  return (
    <GoalCard
      tone="neutral"
      className="flex min-h-110.25 flex-col gap-5 px-6 py-6"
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
