// 코칭 진단 칸: 한줄 진단, 5대 역량, 6축. 개인종합코칭 화면, 인쇄 화면, 회원의 종합현황표가 함께 쓴다.

import type { Coaching } from "@winning/shared/console/coaching.js";
import CoachingRadar, {
  axisStatusText,
} from "@/components/coaching/CoachingRadar";
import { cn } from "@/lib/utils";

type Competency = Coaching["competencies"][number];

export function SummaryCallout({
  summary,
  priorityTask,
}: {
  summary: string;
  priorityTask: string | null;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface-info px-5 py-4">
      <div className="flex flex-col gap-1">
        <p className="text-app-label font-semibold text-primary">한줄 진단</p>
        <p className="text-app-body text-ink-strong">{summary}</p>
      </div>
      {priorityTask && (
        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <p className="text-app-label font-semibold text-primary">우선 과제</p>
          <p className="text-app-body text-ink-strong">{priorityTask}</p>
        </div>
      )}
    </div>
  );
}

export function CompetencyList({
  competencies,
}: {
  competencies: (Pick<
    Competency,
    "key" | "name" | "score" | "basisUsed" | "basisTotal"
  > & {
    /** 점수를 못 낼 때 대신 쓰는 말. */
    fallback?: string | undefined;
  })[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-app-label font-semibold text-ink-strong">
        대학 평가 5대 역량
      </h3>
      <ul aria-label="대학 평가 5대 역량" className="flex flex-col gap-3">
        {competencies.map((c) => (
          <li key={c.key} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-app-label font-semibold text-ink-strong">
                {c.name}
              </span>
              <span className="text-app-label font-bold text-ink-strong">
                {c.score !== null
                  ? `${c.score}점`
                  : (c.fallback ?? "자료 없음")}
              </span>
            </div>
            <div className="h-2 rounded-full bg-surface-muted">
              <div
                className="h-2 rounded-full bg-primary"
                style={{ width: `${c.score ?? 0}%` }}
              />
            </div>
            <span className="text-app-caption text-ink-sub">
              근거 {c.basisUsed}/{c.basisTotal}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AxisPanel({
  axes,
  highlights,
}: Pick<Coaching, "axes" | "highlights">) {
  const { strongest, weakest } = highlights;
  return (
    <div className="flex flex-col items-center gap-3">
      <h3 className="self-start text-app-label font-semibold text-ink-strong">
        6축 종합 진단
      </h3>
      <CoachingRadar axes={axes} />
      <ul aria-label="6축 종합 진단" className="grid w-full gap-2">
        {axes.map((a) => (
          <li
            key={a.key}
            className={cn(
              "flex items-baseline justify-between gap-2 text-app-label",
              a.status === "scored" ? "text-ink-strong" : "text-ink-sub",
            )}
          >
            <span>{a.name}</span>
            <span className="font-semibold">{axisStatusText(a)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid w-full gap-1 text-app-label">
        {strongest && (
          <div className="flex gap-2">
            <dt className="text-ink-sub">최대장점</dt>
            <dd className="font-semibold text-ink-strong">
              {strongest.name} {strongest.score}점
            </dd>
          </div>
        )}
        {weakest && (
          <div className="flex gap-2">
            <dt className="text-ink-sub">가장 시급한 축</dt>
            <dd className="font-semibold text-ink-strong">
              {weakest.name} {weakest.score}점
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}
