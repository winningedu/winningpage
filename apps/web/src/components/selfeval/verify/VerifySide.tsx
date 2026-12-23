import { CARD, CARD_TITLE } from "@/components/growth/start/cardStyles";
import {
  saveBadge,
  type VerificationSummary,
} from "@/components/selfeval/verify/verifyLogic";
import { Button } from "@/components/ui/button";
import { siteWording } from "@/config/wording";
import type { SessionActivityView } from "@/lib/selfeval/types";

interface WorkProps {
  charged: boolean | null;
  quota: { remaining: number | null; total: number | null } | null;
  /** 적용된 성장설계 방향의 대주제. 없으면 "방향 없이 진행". */
  direction: string | null;
  activities: SessionActivityView[];
}

interface SaveProps {
  busy: boolean;
  onSave: () => void;
  onCopy: () => void;
  onBack: () => void;
}

// 검증 화면 우측 세 카드(시안 43, 52): 검증 요약, 이번 작업, 저장.

const BADGE_TONE = {
  ok: "bg-emerald-100 text-emerald-800",
  warning: "bg-surface-warning text-ink-strong",
  error: "bg-error/10 text-error",
} as const;

const ROW =
  "flex items-center justify-between gap-2 text-app-label text-ink-strong";

export function SummaryCard({ summary }: { summary: VerificationSummary }) {
  const badge = saveBadge(summary);
  return (
    <aside className={CARD} aria-label="검증 요약">
      <h2 className={CARD_TITLE}>검증 요약</h2>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-app-stat font-bold text-ink-strong">
          {summary.total} / 100
        </p>
        {summary.promptMissing && (
          <span className="text-app-caption text-ink-sub">문항 미입력</span>
        )}
        <span
          className={`rounded-full px-2.5 py-0.5 text-app-caption font-semibold ${BADGE_TONE[badge.tone]}`}
        >
          {badge.label}
        </span>
      </div>
      <ul className="mt-4 flex flex-col gap-1.5">
        <li className={ROW}>전체 항목 {summary.totalChecks}</li>
        <li className={ROW}>통과 {summary.passChecks}</li>
        <li className={ROW}>확인 필요 {summary.needChecks}</li>
        <li className={ROW}>필수 수정 {summary.mandatoryCount}</li>
        <li className={ROW}>상투어 밀도 {summary.clicheDensity}</li>
        <li className={ROW}>수치 근거 {summary.numberCount}건</li>
        <li className={ROW}>문장 {summary.sentenceCount}개</li>
      </ul>
      <p className="mt-4 text-app-caption text-ink-sub">
        {siteWording(
          "이 점수는 학교 채점이나 학생부 평가 예측이 아니라 위닝 내부 기준입니다",
        )}
      </p>
    </aside>
  );
}

export function WorkCard({ charged, quota, direction, activities }: WorkProps) {
  const core = activities.filter((a) => a.role === "core");
  const support = activities.filter((a) => a.role === "support");
  return (
    <aside className={CARD} aria-label="이번 작업">
      <h2 className={CARD_TITLE}>이번 작업</h2>
      <ul className="mt-3 flex flex-col gap-1.5">
        {charged && <li className={ROW}>1회 차감</li>}
        {quota && quota.remaining !== null && quota.total !== null && (
          <li className={ROW}>
            남은 횟수 {quota.remaining} / {quota.total}
          </li>
        )}
        <li className={ROW}>{direction ?? "방향 없이 진행"}</li>
        {core.map((a) => (
          <li key={a.activityRecordId} className={ROW}>
            핵심 {a.record.topic ?? "자료 없음"}
          </li>
        ))}
        {support.map((a) => (
          <li key={a.activityRecordId} className={ROW}>
            보조 {a.record.topic ?? "자료 없음"}
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function SaveCard({ busy, onSave, onCopy, onBack }: SaveProps) {
  return (
    <aside className={CARD} aria-label="저장">
      <h2 className={CARD_TITLE}>저장</h2>
      <div className="mt-3 flex flex-col gap-2">
        <Button
          type="button"
          size="lg"
          className="h-10 text-app-label font-semibold"
          disabled={busy}
          onClick={onSave}
        >
          최종본으로 저장
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-10 text-app-label font-medium"
          onClick={onCopy}
        >
          전체 복사
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-10 text-app-label font-medium"
          onClick={onBack}
        >
          작성 화면으로
        </Button>
      </div>
    </aside>
  );
}
