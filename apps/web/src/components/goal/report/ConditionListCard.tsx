import type { ReactNode } from "react";
import GoalCard from "@/components/goal/GoalCard";

interface ConditionRow {
  label: string;
  emoji?: ReactNode;
  value?: ReactNode;
}

interface ConditionListCardProps {
  title?: ReactNode;
  rows: ConditionRow[];
}

// Row1 카드③ `이번 주/달 컨디션` — 이모지 + 라벨 + 일수 3행 리스트(196×200, part-11 §245~247).
export default function ConditionListCard({
  title,
  rows,
}: ConditionListCardProps) {
  return (
    <GoalCard tone="neutral" className="flex min-h-50 flex-col gap-4 px-5 py-6">
      <h3 className="text-app-card-title font-bold text-ink-strong">{title}</h3>
      <ul className="flex flex-1 flex-col justify-center gap-4">
        {rows.map((row) => (
          <li
            key={row.label}
            className="flex items-center justify-between text-app-label"
          >
            <span className="flex items-center gap-2">
              <span aria-hidden="true">{row.emoji}</span>
              <span className="text-ink">{row.label}</span>
            </span>
            <span className="font-semibold text-ink-strong">{row.value}</span>
          </li>
        ))}
      </ul>
    </GoalCard>
  );
}
