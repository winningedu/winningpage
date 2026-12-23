// QA65 추가 반 표시. 추가 반이 있는 학생만 기본 반 라벨과 추가 반 줄을 더한다.

import Chip from "@/pages/console/Chip";
import { NO_NUMBER_LABEL } from "@/pages/console/students/studentLabel";
import type { StudentRow } from "@/pages/console/students/types";

export function BaseClassMark({ row }: { row: StudentRow }) {
  if (row.extraClasses.length === 0) return null;
  return <Chip tone="Neutral">기본 반</Chip>;
}

export function ExtraClassLines({ row }: { row: StudentRow }) {
  return row.extraClasses.map((extra) => (
    <span
      key={extra.classId}
      className="flex flex-wrap items-center gap-2 text-app-caption text-ink"
    >
      <Chip tone="Info">{`추가 반 ${extra.className}`}</Chip>
      <span>{NO_NUMBER_LABEL}</span>
    </span>
  ));
}
