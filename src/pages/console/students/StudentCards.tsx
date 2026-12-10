// W6 휴대폰 카드 목록. 이름은 줄여 쓰지 않고 줄바꿈한다.

import Chip from "../Chip";
import NameCell from "../NameCell";
import { useGradeLabel } from "../useConsoleMe";
import EditIconButton from "./EditIconButton";
import { BaseClassMark, ExtraClassLines } from "./ExtraClasses";
import RateCell from "./RateCell";
import ServiceIcons from "./ServiceIcons";
import SpecialReasons from "./SpecialReasons";
import { gradeClassOf, joinedLabel, numberOf } from "./studentLabel";
import type { SpecialThresholds, StudentRow } from "./types";
import UrgencyChip from "./UrgencyChip";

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
