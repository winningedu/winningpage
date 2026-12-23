import type { ReactNode } from "react";
import GoalCard from "@/components/goal/GoalCard";
import InsightBox from "@/components/goal/InsightBox";

interface ConditionTileProps {
  emoji?: ReactNode;
  label: string;
  value?: ReactNode;
  avg?: ReactNode;
}

interface ConditionTileCardProps {
  title?: ReactNode;
  tiles: ConditionTileProps[];
  tip?: { variant?: string; text?: ReactNode } | null | undefined;
}

// Row3 카드② — docs/figma-goal/00-INDEX.md §5-4 `ConditionTile`. 시안 원 제목은 `시간대별 학습
// 효율`이지만 내용은 컨디션 타일이라 결함5로 `컨디션별 학습량`으로 정정했다(이 컴포넌트는
// title을 그대로 받는다). 타일 4개(😆/🙂/😣/😫) + 하단 인사이트 박스 — 실배선(D6, 팀장 확정)이
// great/normal/tired/exhausted 4종 전부를 노출해야 해서 시안 원안(3타일)에서 grid-cols를
// 4로 늘렸다(판단 지점, 시안 결함 정정과 별개의 실배선 요구사항 반영).
function ConditionTile({ emoji, label, value, avg }: ConditionTileProps) {
  return (
    <div className="flex h-33 w-full flex-col items-center justify-center gap-1 rounded-xl bg-white px-2 text-center">
      <span className="text-app-stat leading-none" aria-hidden="true">
        {emoji}
      </span>
      <span className="whitespace-nowrap text-app-label font-semibold text-ink-strong">
        {label}
      </span>
      <span className="text-app-body font-bold leading-[1.3] text-ink-strong">
        {value}
      </span>
      <span className="whitespace-nowrap text-app-caption text-ink-sub">
        {avg}
      </span>
    </div>
  );
}

export default function ConditionTileCard({
  title,
  tiles,
  tip,
}: ConditionTileCardProps) {
  return (
    <GoalCard
      tone="neutral"
      className="flex min-h-89.75 flex-col gap-5 px-6 py-6"
    >
      <h3 className="text-app-card-title font-bold text-ink-strong">{title}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((tile) => (
          <ConditionTile key={tile.label} {...tile} />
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
