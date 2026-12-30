// W6 필터. 값을 고르는 동안은 칸에만 두고 "검색"을 눌러야 조회한다.
// 관리자와 학원은 반을 학년그룹을 고른 뒤에만 연다(교 #151). 학원은 그룹 칸이 더해진다.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import FilterSelect from "@/pages/console/FilterSelect";
import {
  type ClassOption,
  classesOf,
  gradesOf,
  groupsOf,
  studentClassesOf,
  studentGradesOf,
  studentGroupsOf,
} from "@/pages/console/useClasses";
import { useGradeLabel } from "@/pages/console/useConsoleMe";
import { useGroupOptions } from "@/pages/console/useGroups";

export interface StudentFilterValues {
  grade: string;
  groupId: string;
  classId: string;
  q: string;
  serviceStatus: string;
}

interface StudentFilterBarProps {
  classes: ClassOption[];
  initial: StudentFilterValues;
  /** 담임은 학년을 고르지 않아도 반을 고를 수 있다. */
  classNeedsGrade: boolean;
  showGroup: boolean;
  primaryClassId: string | null;
  /** 프리미엄 기관에만 서비스 상태 칸을 둔다. 그 기관은 반에 학년이 없어 학년도 학생 학년으로 고른다. */
  showServiceStatus: boolean;
  special: boolean;
  onToggleSpecial: () => void;
  onSearch: (values: StudentFilterValues) => void;
}

const ALL = { value: "", label: "전체" };
const SERVICE_STATUS_OPTIONS = [
  { value: "", label: "상태 전체" },
  { value: "not_started", label: "작성 전" },
  { value: "in_progress", label: "진행" },
  { value: "done", label: "완료" },
];

export default function StudentFilterBar({
  classes,
  initial,
  classNeedsGrade,
  showGroup,
  primaryClassId,
  showServiceStatus,
  special,
  onToggleSpecial,
  onSearch,
}: StudentFilterBarProps) {
  const gradeLabel = useGradeLabel();
  const [values, setValues] = useState(initial);
  const gradeOptions = showServiceStatus ? studentGradesOf : gradesOf;
  const classOptions = showServiceStatus ? studentClassesOf : classesOf;
  const groups = useGroupOptions(
    classes,
    values.grade,
    values.groupId,
    showGroup,
    showServiceStatus ? studentGroupsOf : groupsOf,
  );
  const change = (patch: Partial<StudentFilterValues>) =>
    setValues((prev) => ({ ...prev, ...patch }));
  const classDisabled = classNeedsGrade && values.grade === "";
  const search = () => onSearch(values);

  return (
    <div className="flex flex-col gap-2 px-4 py-6 md:flex-row md:flex-wrap md:items-center md:gap-3 md:px-8 lg:px-12">
      <div className="grid grid-cols-2 gap-2 md:flex md:gap-3">
        <FilterSelect
          label="학년"
          value={values.grade}
          options={[
            ALL,
            ...gradeOptions(classes).map((g) => ({
              value: g,
              label: gradeLabel(g),
            })),
          ]}
          onChange={(grade) => change({ grade, groupId: "", classId: "" })}
        />
        {showGroup && (
          <FilterSelect
            label="그룹"
            value={values.groupId}
            options={[
              ALL,
              ...groups.map((g) => ({
                value: g.id,
                label: g.name,
              })),
            ]}
            onChange={(groupId) => change({ groupId, classId: "" })}
          />
        )}
        <FilterSelect
          label="반"
          value={values.classId}
          disabled={classDisabled}
          options={[
            ALL,
            ...classOptions(classes, values.grade, values.groupId).map((c) => ({
              value: c.id,
              label: `${c.name}반${c.id === primaryClassId ? " (주)" : ""}`,
            })),
          ]}
          onChange={(classId) => change({ classId })}
        />
        {showServiceStatus && (
          <FilterSelect
            label="서비스"
            value={values.serviceStatus}
            options={SERVICE_STATUS_OPTIONS}
            onChange={(serviceStatus) => change({ serviceStatus })}
          />
        )}
      </div>
      {classDisabled && (
        <p className="text-app-caption text-ink-sub">학년을 먼저 골라요</p>
      )}
      <div className="flex gap-2">
        <Input
          value={values.q}
          placeholder="이름 검색"
          onChange={(e) => change({ q: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && search()}
          className="h-11 min-w-0 flex-1 rounded-lg border-line px-4 text-app-label md:h-10 md:w-[16.25rem] md:flex-none"
        />
        <Button
          type="button"
          onClick={search}
          className="h-11 w-[4.5rem] rounded-lg px-5 text-app-label font-semibold md:h-10"
        >
          검색
        </Button>
      </div>
      <Button
        type="button"
        variant="outline"
        aria-pressed={special}
        onClick={onToggleSpecial}
        className={cn(
          "h-11 rounded-lg border-line px-5 text-app-label font-semibold text-primary md:h-10",
          special && "bg-surface-info",
        )}
      >
        특이학생만
      </Button>
    </div>
  );
}
