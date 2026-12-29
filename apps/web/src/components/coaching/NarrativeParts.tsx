// 개인종합코칭의 문장 칸: 강점과 보완, 향후 진로계획, 학습방법. 콘솔과 회원 화면이 같이 쓴다.
// 비어 있는 칸은 그리지 않는다.

import type { Coaching } from "@winning/shared/console/coaching.js";

type CoachingNarrativeProps = Pick<
  Coaching["text"],
  "strengths" | "weaknesses" | "careerPlan" | "studyMethods"
>;

export function CoachingBullets({
  title,
  items,
}: {
  title: string;
  items: string[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-app-label font-semibold text-ink-strong">{title}</h3>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => (
          <li
            key={item}
            className="flex gap-2 text-app-body text-ink-strong before:mt-2.5 before:size-1.5 before:shrink-0 before:rounded-full before:bg-primary"
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CoachingNarrative({
  strengths,
  weaknesses,
  careerPlan,
  studyMethods,
}: CoachingNarrativeProps) {
  const hasStrengthsOrWeaknesses = strengths.length + weaknesses.length > 0;
  return (
    <>
      {hasStrengthsOrWeaknesses && (
        <div className="grid gap-4 md:grid-cols-2">
          {strengths.length > 0 && (
            <div className="rounded-xl bg-surface-info p-5">
              <CoachingBullets title="강점" items={strengths} />
            </div>
          )}
          {weaknesses.length > 0 && (
            <div className="rounded-xl bg-surface-muted p-5">
              <CoachingBullets title="보완" items={weaknesses} />
            </div>
          )}
        </div>
      )}
      {careerPlan && (
        <div className="flex flex-col gap-3">
          <h3 className="text-app-label font-semibold text-ink-strong">
            향후 진로계획
          </h3>
          <ul aria-label="향후 진로계획" className="flex flex-col gap-2">
            {careerPlan.map((row) => (
              <li key={row.label} className="flex gap-4">
                <span className="w-[4.5rem] shrink-0 text-app-label font-semibold text-ink-strong">
                  {row.label}
                </span>
                <span className="text-[0.9375rem] text-ink-strong">
                  {row.items.join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <CoachingBullets title="학습방법" items={studyMethods} />
    </>
  );
}
