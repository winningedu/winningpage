// 지정 상세의 자료함, 회차 만들기, 옵션 등록(ADM-009, ADM-011).

import { useState } from "react";
import { useMaterialSummary } from "@/components/premium-materials/api";
import MaterialLibrary from "@/components/premium-materials/MaterialLibrary";
import { Button } from "@/components/ui/button";
import EnrollmentControls from "@/pages/admin/premium-designations/EnrollmentControls";

const MATERIALS = "admin/premium-materials";

export default function DesignationMaterials({
  studentId,
  canEdit,
}: {
  studentId: string;
  canEdit: boolean;
}) {
  // 비우면 서버가 지금 학년도를 고른다. 지난 학년도 자료는 골라서 본다.
  const [schoolYear, setSchoolYear] = useState<number>();
  const url = `admin/premium-designations/students/${studentId}/summary`;
  const { data: summary, error } = useMaterialSummary(
    studentId,
    schoolYear === undefined ? url : `${url}?schoolYear=${schoolYear}`,
  );

  return (
    <section aria-label="자료함" className="space-y-3">
      <h2 className="text-base font-bold">자료함</h2>
      {error ? <p role="alert">자료 현황을 불러오지 못했습니다.</p> : null}
      {summary ? (
        <>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSchoolYear(summary.schoolYear - 1)}
            >
              이전 학년도
            </Button>
            <p>{summary.schoolYear}학년도</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSchoolYear(summary.schoolYear + 1)}
            >
              다음 학년도
            </Button>
          </div>
          {canEdit ? (
            <EnrollmentControls
              studentId={studentId}
              schoolYear={summary.schoolYear}
            />
          ) : null}
          <MaterialLibrary
            base={MATERIALS}
            studentId={studentId}
            summary={summary}
            canEdit={canEdit}
          />
        </>
      ) : null}
    </section>
  );
}
