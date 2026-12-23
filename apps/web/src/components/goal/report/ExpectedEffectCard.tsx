import type { ReactNode } from "react";
import GoalCard from "@/components/goal/GoalCard";

interface ExpectedEffectCardProps {
  title?: ReactNode;
  pills: string[];
  caption?: ReactNode;
}

// Row4(월간 전용) 카드③ `기대 효과` — part-15 §269(pill 371×55 ×3 + 각주). pill 톤 2종(파랑/
// 베이지)이 카테고리별로 다르다는 관측(part-15 §380)이 있으나 규칙이 불명확해 균일 스타일로
// 통일한다(추정, 과도한 분기 방지).
export default function ExpectedEffectCard({
  title,
  pills,
  caption,
}: ExpectedEffectCardProps) {
  return (
    <GoalCard
      tone="cream"
      className="flex min-h-89.75 flex-col gap-4 px-6 py-6"
    >
      <h3 className="text-app-card-title font-bold text-ink-strong">{title}</h3>
      <div className="flex flex-col gap-2.5">
        {pills.map((pill) => (
          <span
            key={pill}
            className="inline-flex w-fit items-center rounded-lg bg-white px-4 py-2.5 text-app-label font-semibold text-ink-strong"
          >
            {pill}
          </span>
        ))}
      </div>
      <p className="mt-auto text-app-caption leading-normal text-ink-sub">
        {caption}
      </p>
    </GoalCard>
  );
}
