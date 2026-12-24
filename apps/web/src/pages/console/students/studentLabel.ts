// W6 표기. 학년그룹과 반은 "2학년 3반", 학원은 그룹을 학년 칸에 붙여 "1학년-A레벨 1반"(사이트 결정 4).

import { dateOf } from "@/pages/console/date";
import { slotLabel } from "@/pages/console/slotLabel";
import type { StudentRow } from "@/pages/console/students/types";
import type { GradeLabeler } from "@/pages/console/types";

export const gradeClassOf = (
  row: StudentRow,
  academy: boolean,
  gradeLabel: GradeLabeler,
): string => {
  const slot = slotLabel(
    {
      grade: row.grade,
      groupName: academy ? row.groupName : null,
      className: row.className,
      number: null,
    },
    gradeLabel,
  );
  // 프리미엄 회원은 학년 없이 지정될 수 있다.
  return row.premium && !row.grade ? `학년 없음 ${slot}`.trim() : slot;
};

/** 종료일 당일이 D-0 이고 지난 뒤에는 "종료". 지정 기록이 없으면 "-". */
export const ddayLabel = (dday: number | null): string => {
  if (dday === null) return "-";
  return dday < 0 ? "종료" : `D-${dday}`;
};

export const NO_NUMBER_LABEL = "번호 미입력";

export const numberOf = (row: StudentRow): string =>
  row.number === null ? NO_NUMBER_LABEL : `${row.number}번`;

/** 2026-03-02 를 2026.03.02 로. */
export const joinedLabel = (joinedAt: string | null): string =>
  joinedAt ? dateOf(joinedAt) : "";
