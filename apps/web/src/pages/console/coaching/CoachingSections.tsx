// W9 문구 칸: 상담 포인트, 강점과 보완, 향후 진로계획, 학습방법, 목표관리 상담 의견.
// 서버가 만든 문장을 그대로 그린다. 비어 있는 칸은 그리지 않는다.

import {
  CoachingBullets,
  CoachingNarrative,
} from "@/components/coaching/NarrativeParts";
import type { Coaching } from "@/pages/console/coaching/types";

/** 종합 진단 상담 포인트, 강점과 보완, 향후 진로계획, 학습방법과 고지 문장. */
export function Narrative({ data }: { data: Coaching }) {
  const { text } = data;
  const points = [
    ...text.points,
    ...(text.gradeInputCheck ? [text.gradeInputCheck] : []),
    ...(text.competencyGap ? [text.competencyGap] : []),
  ];
  return (
    <>
      {points.length > 0 && (
        <div className="flex flex-col gap-2">
          <CoachingBullets title="종합 진단 상담 포인트" items={points} />
          <p className="text-app-caption text-ink-sub">
            점수는 서비스 내부 기준이며 대학 평가, 합격 예측이 아닙니다
          </p>
        </div>
      )}
      <CoachingNarrative
        strengths={text.strengths}
        weaknesses={text.weaknesses}
        careerPlan={text.careerPlan}
        studyMethods={text.studyMethods}
      />
      <div className="flex flex-col gap-1 text-app-caption text-ink-sub">
        <p>
          서비스 이용 데이터로 자동 구성한 상담 참고안이며 선생님 판단으로 보완.
        </p>
        <p>학교생활기록부 기재 문구가 아닙니다</p>
      </div>
    </>
  );
}

/** 목표관리 상담 의견. 미이용이면 한 줄만. */
export function GoalOpinionCard({ data }: { data: Coaching }) {
  const opinion = data.text.goalOpinion;
  if (!opinion) return null;
  const rows = opinion.details
    ? [
        ["기록 흐름", opinion.details.recordFlow],
        ["요일 패턴", opinion.details.weekdayPattern],
        ["방해 요인", opinion.details.distractions],
      ]
    : [];
  return (
    <section
      aria-label="목표관리 상담 의견"
      className="flex flex-col gap-4 rounded-2xl bg-goal-cardTone-neutral p-5 md:px-8 md:py-7"
    >
      <h2 className="text-app-card-title font-semibold text-ink-strong">
        목표관리 상담 의견
      </h2>
      <p className="text-app-body text-ink-strong">{opinion.summary}</p>
      {opinion.details && (
        <>
          <dl className="flex flex-col gap-2">
            {rows.map(([key, value]) => (
              <div key={key} className="flex gap-4">
                <dt className="w-[4.5rem] shrink-0 text-app-label font-semibold text-ink-strong">
                  {key}
                </dt>
                <dd className="text-app-body text-ink-strong">{value}</dd>
              </div>
            ))}
          </dl>
          <CoachingBullets
            title="상담 질문"
            items={opinion.details.questions}
          />
        </>
      )}
    </section>
  );
}
