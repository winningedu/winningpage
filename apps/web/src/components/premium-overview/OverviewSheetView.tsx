// 학생종합현황표 표. 무엇을 담을지는 서버가 정하므로 응답에 있는 칸만 그린다.

import type { ServiceKey } from "@winning/shared/console/students.js";
import type { OverviewSheet } from "@winning/shared/premium/overview.js";
import { ddayLabel } from "@/components/premium-overview/ddayLabel";
import ReportSummarySection from "@/components/premium-overview/ReportSummarySection";
import StudyTimeSection from "@/components/premium-overview/StudyTimeSection";
import { Button } from "@/components/ui/button";
import { SERVICE_NAMES } from "@/lib/serviceNames";

interface OverviewSheetViewProps {
  sheet: OverviewSheet;
  /** 콘솔만 넘긴다. */
  onCheckProgress?: (service: ServiceKey) => void;
}

const PROGRESS_LABEL = {
  not_started: "작성 전",
  in_progress: "진행",
  done: "완료",
} as const;

/** 학생이 직접 쓰는 서비스. 나머지 3종의 "학생 계정으로 들어가기"는 U5 가 이 칸에 더한다. */
const STUDENT_PERFORMED: readonly ServiceKey[] = [
  "performance",
  "selfeval",
  "inquiry",
];

export default function OverviewSheetView({
  sheet,
  onCheckProgress,
}: OverviewSheetViewProps) {
  const { student, dday, progress, studyTime, materials } = sheet;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line p-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-app-section font-semibold text-ink-strong">
            {student.name}
          </h2>
          <p className="text-app-label text-ink-sub">
            {[student.grade, student.loginId].filter(Boolean).join(" ")}
          </p>
        </div>
        {dday !== null && (
          <dl className="flex items-center gap-2">
            <dt className="text-app-label text-ink-sub">남은 기간</dt>
            <dd className="text-app-card-title font-bold text-ink-strong">
              {ddayLabel(dday)}
            </dd>
          </dl>
        )}
      </section>
      {progress && (
        <section className="flex flex-col gap-3 rounded-2xl border border-line p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-app-card-title font-semibold text-ink-strong">
              서비스 진행
            </h2>
            <p className="text-app-label text-ink-sub">
              완료 {progress.doneCount}/{SERVICE_NAMES.length}
            </p>
          </div>
          <ul className="flex flex-col divide-y divide-line">
            {SERVICE_NAMES.map(([key, name]) => (
              <li key={key} className="flex min-h-14 items-center gap-4 py-2">
                <span className="flex-1 text-app-body text-ink-strong">
                  {name}
                </span>
                <span className="text-app-label font-semibold text-ink-strong">
                  {PROGRESS_LABEL[progress.services[key]]}
                </span>
                <span className="flex w-24 justify-end">
                  {onCheckProgress && STUDENT_PERFORMED.includes(key) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onCheckProgress(key)}
                    >
                      진행 확인
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {studyTime !== undefined && <StudyTimeSection studyTime={studyTime} />}
      {materials && <ReportSummarySection materials={materials} />}
    </div>
  );
}
