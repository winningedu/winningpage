// W6 표(데스크톱과 태블릿). 태블릿은 표가 좁아 가로로 밀어 본다(이름 칸은 고정).

import { ddayLabel } from "@/components/premium-overview/ddayLabel";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { useGradeLabel, useIsPremium } from "@/pages/console/useConsoleMe";

interface StudentTableProps {
  rows: StudentRow[];
  academy: boolean;
  /** 특이학생만 보는 중이면 사유 열을 더한다. */
  showReasons: boolean;
  thresholds: SpecialThresholds;
  onOpen: (studentId: string) => void;
  onEdit: (studentId: string) => void;
}

export default function StudentTable({
  rows,
  academy,
  showReasons,
  thresholds,
  onOpen,
  onEdit,
}: StudentTableProps) {
  const gradeLabel = useGradeLabel();
  const isPremium = useIsPremium();
  return (
    // 태블릿에서 표가 가로로 밀리므로 키보드로도 닿게 한다(빌드 로그 구현 메모).
    // biome-ignore lint/a11y/noNoninteractiveTabindex: 스크롤 영역은 키보드 초점을 받아야 한다.
    <section aria-label="학생 목록" tabIndex={0} className="overflow-x-auto">
      <Table className="min-w-[64.25rem]">
        <TableHeader>
          <TableRow>
            <TableHead>학습진단 긴급도</TableHead>
            <TableHead>이름 (가입일)</TableHead>
            {isPremium && (
              <TableHead>
                <span className="sr-only">학생종합코칭</span>
              </TableHead>
            )}
            <TableHead>학년/반/번호</TableHead>
            <TableHead>주간 목표시간 달성율</TableHead>
            <TableHead>이용서비스</TableHead>
            {isPremium && (
              <>
                <TableHead>아이디</TableHead>
                <TableHead>완료 서비스</TableHead>
                <TableHead>이용 종료</TableHead>
              </>
            )}
            {showReasons && <TableHead>특이 사유</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.studentId}>
              <TableCell>
                <UrgencyChip level={row.urgency} />
              </TableCell>
              <TableCell className="sticky left-0 bg-background">
                {row.pending ? (
                  <span className="flex flex-col items-start gap-0.5">
                    <NameCell name={row.displayName} />
                    <span className="pl-11">
                      <Chip tone="Neutral">미가입</Chip>
                    </span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onOpen(row.studentId)}
                      title={row.displayName}
                      className="flex flex-col items-start gap-0.5 text-left"
                    >
                      <NameCell name={row.displayName} />
                      <span className="pl-11 text-app-caption text-ink-sub">
                        {joinedLabel(row.joinedAt)}
                      </span>
                    </button>
                    {row.canEdit && (
                      <EditIconButton onClick={() => onEdit(row.studentId)} />
                    )}
                  </span>
                )}
              </TableCell>
              {isPremium && (
                <TableCell>
                  {!row.pending && <OverviewButton studentId={row.studentId} />}
                </TableCell>
              )}
              <TableCell>
                <span className="flex flex-col items-start gap-1">
                  <span className="flex items-center gap-2 text-app-label text-ink">
                    <span>{gradeClassOf(row, academy, gradeLabel)}</span>
                    <span aria-hidden className="h-3 w-px bg-border" />
                    <span>{numberOf(row)}</span>
                    <BaseClassMark row={row} />
                  </span>
                  <ExtraClassLines row={row} />
                </span>
              </TableCell>
              <TableCell>
                <RateCell row={row} />
              </TableCell>
              <TableCell>
                <ServiceIcons
                  services={row.services}
                  count={row.serviceCount}
                />
              </TableCell>
              {isPremium && (
                <>
                  <TableCell>{row.premium?.loginId ?? "-"}</TableCell>
                  <TableCell>
                    {row.premium ? `${row.premium.doneCount}/6` : "-"}
                  </TableCell>
                  <TableCell>{ddayLabel(row.premium?.dday ?? null)}</TableCell>
                </>
              )}
              {showReasons && (
                <TableCell>
                  <SpecialReasons
                    reasons={row.specialReasons}
                    thresholds={thresholds}
                  />
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
