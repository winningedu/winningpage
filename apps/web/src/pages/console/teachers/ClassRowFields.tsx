// W14b 개별 등록과 W16a 담당 추가가 함께 쓰는 학급 입력 한 줄. 학년그룹, (그룹이 있으면) 그룹, 반.
// 없는 학급은 서버가 만든다(fn_class_ensure)라 반은 목록에서 고르지 않고 적는다.

import { normalizeClassName } from "@winning/core/console/className.js";
import { SCHOOL_GRADES } from "@winning/shared/common/grades.js";
import { MIXED_GRADE } from "@/pages/console/classLabel";
import FilterSelect from "@/pages/console/FilterSelect";
import TextField from "@/pages/console/TextField";
import type { ClassInput } from "@/pages/console/teachers/types";

interface ClassRowFieldsProps {
  value: ClassInput;
  groups: { id: string; name: string }[];
  /** 학원만 다학년을 고를 수 있다. */
  academy: boolean;
  onChange: (value: ClassInput) => void;
}

export const GRADES = SCHOOL_GRADES;

export const EMPTY_CLASS: ClassInput = { grade: "", groupId: "", name: "" };

/** 비어 있는 줄은 버리고 서버 모양으로 바꾼다. 줄이 하나라도 덜 채워졌으면 null. */
export function toClassBody(
  rows: ClassInput[],
): { grade: string | null; name: string; groupId?: string }[] | null {
  const filled = rows.filter((r) => r.grade !== "" || r.name.trim() !== "");
  if (filled.some((r) => r.grade === "" || normalizeClassName(r.name) === "")) {
    return null;
  }
  return filled.map((r) => ({
    grade: r.grade === MIXED_GRADE ? null : r.grade,
    name: normalizeClassName(r.name),
    ...(r.groupId ? { groupId: r.groupId } : {}),
  }));
}

const MIXED_HELPER = "학년이 섞여 있으면 다학년을 선택하여 주세요";

export default function ClassRowFields({
  value,
  groups,
  academy,
  onChange,
}: ClassRowFieldsProps) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <FilterSelect
        variant="stacked"
        label="학년"
        value={value.grade}
        options={[
          { value: "", label: "선택" },
          ...GRADES.map((g) => ({ value: g, label: g })),
          ...(academy ? [{ value: MIXED_GRADE, label: "다학년" }] : []),
        ]}
        onChange={(grade) => onChange({ ...value, grade })}
      />
      {groups.length > 0 && (
        <FilterSelect
          variant="stacked"
          label="그룹"
          value={value.groupId}
          options={[
            { value: "", label: "없음" },
            ...groups.map((g) => ({ value: g.id, label: g.name })),
          ]}
          onChange={(groupId) => onChange({ ...value, groupId })}
        />
      )}
      <TextField
        label="반"
        value={value.name}
        placeholder="예: 3 또는 A"
        onChange={(e) => onChange({ ...value, name: e.target.value })}
      />
      {academy && (
        <p className="basis-full text-app-caption text-ink-sub">
          {MIXED_HELPER}
        </p>
      )}
    </div>
  );
}
