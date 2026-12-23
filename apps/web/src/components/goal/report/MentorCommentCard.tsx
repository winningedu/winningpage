import type { ReactNode } from "react";
import GoalCard from "@/components/goal/GoalCard";

interface MentorCommentCardProps {
  title?: ReactNode;
  dateLabel?: ReactNode;
  body?: ReactNode;
}

// 멘토 코멘트 카드(1340×147) — docs/figma-goal/00-INDEX.md §5-4 `MentorCommentCard`.
// 리포트 최하단 공통 요소. 제목 + 작성일(인라인) + 본문 1문단.
export default function MentorCommentCard({
  title = "멘토 코멘트",
  dateLabel,
  body,
}: MentorCommentCardProps) {
  return (
    <GoalCard tone="neutral" className="flex flex-col gap-3 px-8 py-7">
      <div className="flex items-baseline gap-3">
        <h3 className="text-app-card-title font-bold text-ink-strong">
          {title}
        </h3>
        <span className="text-app-caption text-ink-sub">{dateLabel}</span>
      </div>
      <p className="text-app-body leading-[1.6] text-ink">{body}</p>
    </GoalCard>
  );
}
