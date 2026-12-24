// 지정 상세의 자료함, 회차 만들기, 옵션 등록(ADM-009, ADM-011).

import { useMaterialSummary } from "@/components/premium-materials/api";
import MaterialLibrary from "@/components/premium-materials/MaterialLibrary";

const MATERIALS = "admin/premium-materials";

export default function DesignationMaterials({
  studentId,
  canEdit,
}: {
  studentId: string;
  canEdit: boolean;
}) {
  const { data: summary, error } = useMaterialSummary(
    studentId,
    `admin/premium-designations/students/${studentId}/summary`,
  );

  return (
    <section aria-label="자료함" className="space-y-3">
      <h2 className="text-base font-bold">자료함</h2>
      {error ? <p role="alert">자료 현황을 불러오지 못했습니다.</p> : null}
      {summary ? (
        <>
          <p>{summary.schoolYear}학년도</p>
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
