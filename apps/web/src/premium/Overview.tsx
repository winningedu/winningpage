// 학생과 계약 학부모의 학생종합현황표. 무엇을 담을지는 서버가 정하고 표는 콘솔과 같은 부품을 쓴다.

import type { OverviewCoaching } from "@winning/shared/premium/overview.js";
import {
  AxisPanel,
  CompetencyList,
  SummaryCallout,
} from "@/components/coaching/DiagnosisParts";
import { CoachingNarrative } from "@/components/coaching/NarrativeParts";
import ServiceCards from "@/components/coaching/ServiceCards";
import OverviewSheetView from "@/components/premium-overview/OverviewSheetView";
import { usePremiumOverview } from "@/premium/api";
import RecordView from "@/premium/RecordView";
import ViewerGate from "@/premium/ViewerGate";

const MATERIALS_PATH = "/premium/materials";

/** 선생님의 개인종합코칭 가운데 회원에게 보이는 칸. */
function MemberCoaching({ coaching }: { coaching: OverviewCoaching }) {
  return (
    <section aria-label="개인종합코칭" className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-5 rounded-2xl border border-line p-6">
        <h2 className="text-app-card-title font-semibold text-ink-strong">
          개인종합코칭
        </h2>
        <SummaryCallout
          summary={coaching.summary}
          priorityTask={coaching.priorityTask}
        />
        <div className="grid gap-8 md:grid-cols-2">
          <CompetencyList competencies={coaching.competencies} />
          <AxisPanel axes={coaching.axes} highlights={coaching.highlights} />
        </div>
        <CoachingNarrative
          strengths={coaching.strengths}
          weaknesses={coaching.weaknesses}
          careerPlan={coaching.careerPlan}
          studyMethods={coaching.studyMethods}
        />
      </div>
      <ServiceCards cards={coaching.serviceCards} />
      <p className="text-app-caption text-ink-sub">
        점수와 목표대학 확률은 서비스 내부 기준이며 대학 평가, 합격 예측이
        아닙니다
      </p>
    </section>
  );
}

/** parentOfId 는 학부모가 고른 자녀. 학생 본인은 비운다. */
function Sheet({ parentOfId }: { parentOfId?: string }) {
  const { data, error } = usePremiumOverview(parentOfId);
  return (
    <RecordView
      data={data}
      error={error}
      failMessage="종합현황표를 불러오지 못했어요."
    >
      {(sheet) => (
        <div className="space-y-4 rounded-[1.25rem] bg-white p-5 shadow-sm">
          <OverviewSheetView
            sheet={sheet}
            materialsHref={
              parentOfId
                ? `${MATERIALS_PATH}?studentId=${parentOfId}`
                : MATERIALS_PATH
            }
          />
          {sheet.coaching && <MemberCoaching coaching={sheet.coaching} />}
          {!sheet.progress &&
            sheet.studyTime === undefined &&
            !sheet.materials && (
              <p>학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요</p>
            )}
        </div>
      )}
    </RecordView>
  );
}

export default function Overview() {
  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      <div className="mx-auto max-w-180 space-y-4 px-5 py-10">
        <h1 className="text-xl font-bold text-[#0f1e4a]">학생종합현황표</h1>
        <ViewerGate
          own={() => <Sheet />}
          child={(childId) => <Sheet key={childId} parentOfId={childId} />}
        />
      </div>
    </main>
  );
}
