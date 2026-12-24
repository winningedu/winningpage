// 콘솔 자료함 /teacher/materials(MTR-004, RPT-001~007). 담당 학생을 골라 자료를 올리고 지운다.
// 고른 학생은 주소의 studentId 가 정한다. 학생 이름은 주소에 싣지 않는다.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { cutKeyword } from "@winning/shared/common/keyword.js";
import { premiumAssignedStudentListSchema } from "@winning/shared/premium/materials.js";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useMaterialSummary } from "@/components/premium-materials/api";
import MaterialLibrary from "@/components/premium-materials/MaterialLibrary";
import SchoolYearPicker from "@/components/premium-materials/SchoolYearPicker";
import { api } from "@/lib/http/client";
import FilterSelect from "@/pages/console/FilterSelect";
import PageHeader from "@/pages/console/PageHeader";
import TextField from "@/pages/console/TextField";
import { useGradeLabel } from "@/pages/console/useConsoleMe";

const BASE = "console/materials";
const SEARCH_DEBOUNCE_MS = 300;

function StudentMaterials({ studentId }: { studentId: string }) {
  // 비우면 서버가 지금 학년도를 고른다.
  const [schoolYear, setSchoolYear] = useState<number>();
  const url = `${BASE}/summary?studentId=${studentId}`;
  const { data: summary, error } = useMaterialSummary(
    studentId,
    schoolYear === undefined ? url : `${url}&schoolYear=${schoolYear}`,
  );
  // 고른 학년도를 읽지 못해도 다른 학년도로 옮길 수 있게 고르기를 남긴다.
  const year = summary?.schoolYear ?? schoolYear;
  return (
    <div className="flex flex-col gap-3">
      {year === undefined ? null : (
        <SchoolYearPicker year={year} onChange={setSchoolYear} />
      )}
      {error ? <p role="alert">자료 현황을 불러오지 못했어요.</p> : null}
      {summary ? (
        <MaterialLibrary
          base={BASE}
          studentId={studentId}
          summary={summary}
          canEdit
        />
      ) : null}
    </div>
  );
}

export default function MaterialsPage() {
  const gradeLabel = useGradeLabel();
  const [keyword, setKeyword] = useState("");
  const [q, setQ] = useState("");
  const [params, setParams] = useSearchParams();
  const studentId = params.get("studentId");
  // 검색어를 바꿔 목록에서 빠져도 고른 학생의 이름은 그대로 둔다.
  const [known, setKnown] = useState<{ value: string; label: string }>();
  const { data, error } = useQuery({
    queryKey: ["premium-materials", "students", q],
    queryFn: ({ signal }) =>
      api
        .get(`${BASE}/students`, { signal, searchParams: q ? { q } : {} })
        .json(premiumAssignedStudentListSchema),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    const timer = window.setTimeout(
      () => setQ(cutKeyword(keyword.trim())),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [keyword]);

  const found = (data?.items ?? []).map((student) => {
    const slot = [
      student.grade && gradeLabel(student.grade),
      student.className && `${student.className}반`,
      student.number !== null && `${student.number}번`,
    ]
      .filter(Boolean)
      .join(" ");
    return {
      value: student.id,
      label: slot ? `${student.name} (${slot})` : student.name,
    };
  });
  const listed = found.find((o) => o.value === studentId);
  if (
    listed &&
    (listed.value !== known?.value || listed.label !== known.label)
  ) {
    setKnown(listed);
  }
  const selected = studentId
    ? (listed ??
      (known?.value === studentId
        ? known
        : { value: studentId, label: "선택한 학생" }))
    : undefined;
  const kept = selected && !listed ? [selected] : [];
  const options = [
    { value: "", label: "학생을 선택해 주세요" },
    ...kept,
    ...found,
  ];

  return (
    <>
      <PageHeader
        title="자료함"
        subtitle="담당 학생의 학교 안내문과 리포트 자료를 올리고 지워요"
      />
      <div className="flex max-w-content flex-col gap-4 px-4 md:px-8 lg:px-12">
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <TextField
            label="학생 이름 검색"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <FilterSelect
            label="학생"
            variant="stacked"
            value={selected?.value ?? ""}
            options={options}
            onChange={(id) =>
              setParams(id ? { studentId: id } : {}, { replace: true })
            }
          />
        </div>
        {error ? <p role="alert">학생을 불러오지 못했어요.</p> : null}
        {data?.total === 0 ? (
          <p className="text-app-body text-ink-sub">
            {q ? "찾는 학생이 없어요" : "담당 학생이 없어요"}
          </p>
        ) : null}
        {data && data.total > data.items.length ? (
          <p className="text-app-body text-ink-sub">
            {data.total}명 중 {data.items.length}명만 보여요. 이름으로 찾아
            주세요
          </p>
        ) : null}
        {selected ? (
          <StudentMaterials key={selected.value} studentId={selected.value} />
        ) : null}
      </div>
    </>
  );
}
