import type { ReactNode } from "react";
import StepBadge from "@/components/goal/onboarding/StepBadge";

interface QuestionCardProps {
  step: ReactNode;
  label: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}

// 질문 카드 — docs/figma-goal/00-INDEX.md §5-3 `QuestionCard`.
// 폭 1100(68.75rem, 부모 OnboardingStepShell이 결정), 패딩 좌우 3.75rem/상하 2.5rem →
// 내부 콘텐츠 폭 61.25rem(980px). 배지+라벨 / 질문(h40) / 설명(옵셔널, h20) 순서.
export default function QuestionCard({
  step,
  label,
  title,
  description,
  children,
}: QuestionCardProps) {
  return (
    <div className="w-full rounded-3xl bg-white px-perf-inset py-10">
      <div className="flex items-center gap-3">
        <StepBadge step={step} />
        <span className="text-app-label text-ink-sub">{label}</span>
      </div>

      <h2 className="mt-6 text-app-section font-bold text-ink-strong">
        {title}
      </h2>

      {/* 설명문은 옵셔널 슬롯 — part-01 #2(카드 B)처럼 없는 스텝도 있다(part-01 구현 노트). */}
      {description && (
        <p className="mt-2 text-app-body leading-normal text-ink-sub">
          {description}
        </p>
      )}

      <div className="mt-8">{children}</div>
    </div>
  );
}
