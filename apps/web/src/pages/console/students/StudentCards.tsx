// W6 휴대폰 카드 목록. 이름은 줄여 쓰지 않고 줄바꿈한다.

import { ddayLabel } from "@/components/premium-overview/ddayLabel";
import Chip from "@/pages/console/Chip";
import NameCell from "@/pages/console/NameCell";
import EditIconButton from "@/pages/console/students/EditIconButton";
import {
  BaseClassMark,
  ExtraClassLines,
} from "@/pages/console/students/ExtraClasses";
import OverviewButton from "@/pages/console/students/OverviewButton";
import RateCell from "@/pages/console/students/RateCell";
import ServiceIcons from "@/pages/console/students/ServiceIcons";
import SpecialReasons from "@/pages/console/students/SpecialReasons";
import {
  gradeClassOf,
  joinedLabel,
  numberOf,
} from "@/pages/console/students/studentLabel";
import type {
  SpecialThresholds,
  StudentRow,
} from "@/pages/console/students/types";
import UrgencyChip from "@/pages/console/students/UrgencyChip";
import { useGradeLabel } from "@/pages/console/useConsoleMe";

interface StudentCardsProps {
  rows: StudentRow[];
  academy: boolean;
  showReasons: boolean;
  thresholds: SpecialThresholds;
  onOpen: (studentId: string) => void;
  onEdit: (studentId: string) => void;
}

export default function StudentCards({
  rows,
  academy,
  showReasons,
  thresholds,
  onOpen,
  onEdit,
}: StudentCardsProps) {
  const gradeLabel = useGradeLabel();
  return (
    <ul className="flex flex-col">
      {rows.map((row) => (
        <li
          key={row.studentId}
          className="flex flex-col gap-3 border-b border-line py-4"
        >
          <div className="flex items-start justify-between gap-3">
            {row.pending ? (
              <span className="flex flex-col items-start gap-1">
                <NameCell name={row.displayName} />
                <span className="text-app-caption text-ink">
                  {`${gradeClassOf(row, academy, gradeLabel)} ${numberOf(row)}`}
                </span>
                <Chip tone="Neutral">미가입</Chip>
              </span>
            ) : (
              <span className="flex items-start gap-1">
                <button
                  type="button"
                  onClick={() => onOpen(row.studentId)}
                  className="flex flex-col gap-1 text-left"
                >
                  <NameCell name={row.displayName} />
                  <span className="flex flex-wrap items-center gap-2 text-app-caption text-ink">
                    {`${gradeClassOf(row, academy, gradeLabel)} ${numberOf(row)}`}
                    <BaseClassMark row={row} />
                  </span>
                  <ExtraClassLines row={row} />
                  <span className="text-app-caption text-ink-sub">
                    {joinedLabel(row.joinedAt)}
                  </span>
                </button>
                {row.canEdit && (
                  <EditIconButton onClick={() => onEdit(row.studentId)} />
                )}
              </span>
            )}
            <span className="flex w-[4.75rem] shrink-0 flex-col items-start gap-1">
              <span className="text-app-caption text-ink-sub">
                학습진단 긴급도
              </span>
              <UrgencyChip level={row.urgency} />
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-app-caption text-ink-sub">
              주간 목표시간 달성율
            </span>
            <RateCell row={row} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-app-caption text-ink-sub">이용서비스</span>
            <ServiceIcons services={row.services} count={row.serviceCount} />
          </div>
          {row.premium && (
            <>
              <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-3 text-app-caption">
                <dt className="text-ink-sub">아이디</dt>
                <dd className="text-right text-ink">
                  {row.premium.loginId ?? "-"}
                </dd>
                <dt className="text-ink-sub">완료 서비스</dt>
                <dd className="text-right text-ink">{`${row.premium.doneCount}/6`}</dd>
                <dt className="text-ink-sub">이용 종료</dt>
                <dd className="text-right text-ink">
                  {ddayLabel(row.premium.dday)}
                </dd>
              </dl>
              <OverviewButton studentId={row.studentId} />
            </>
          )}
          {showReasons && (
            <SpecialReasons
              reasons={row.specialReasons}
              thresholds={thresholds}
            />
          )}
        </li>
      ))}
    </ul>
  );
}
