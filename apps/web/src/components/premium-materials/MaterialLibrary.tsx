// 학생 한 명의 자료함(RPT-001~007). 콘솔과 본사가 함께 쓴다.

import { formatDate } from "@winning/core/time/format.js";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import type { PremiumMaterialSummary } from "@winning/shared/premium/rounds.js";
import { useMaterials } from "@/components/premium-materials/api";
import FileList from "@/components/premium-materials/FileList";
import GuideSection from "@/components/premium-materials/GuideSection";
import UploadField from "@/components/premium-materials/UploadField";

interface Props {
  /** 자료 라우트. */
  base: string;
  studentId: string;
  summary: PremiumMaterialSummary;
  canEdit: boolean;
}

export default function MaterialLibrary(props: Props) {
  const { base, studentId, summary, canEdit } = props;
  const { data, error } = useMaterials(base, studentId);
  const files = data?.items ?? [];

  return (
    <div className="space-y-3 text-sm">
      <div className="font-bold text-destructive">
        <p>
          학교생활기록부(학생부)는 학생이나 학부모가 동의해도 올릴 수 없습니다
        </p>
        <p>바이러스 검사를 하지 않아요. 백신으로 확인한 파일만 올려 주세요</p>
      </div>
      {error ? <p role="alert">자료를 불러오지 못했어요.</p> : null}
      {!data && !error ? <p role="status">불러오는 중이에요</p> : null}
      <GuideSection
        base={base}
        studentId={studentId}
        files={data?.items.filter((file) => file.kind === "안내문")}
        canEdit={canEdit}
      />
      {PREMIUM_ITEMS.map((entry) =>
        entry.rounds.map((name, index) => {
          const row = summary.items.find((i) => i.item === entry.item)?.rounds[
            index
          ];
          if (!row) return null;
          const { roundId } = row;
          return (
            <fieldset key={name} className="space-y-1 rounded-sm border p-3">
              <legend className="font-medium">{name}</legend>
              <p className="flex gap-2">
                {entry.kind === "옵션" ? (
                  <span>{row.status === "등록" ? "신청함" : "신청 안 함"}</span>
                ) : null}
                <span>
                  {row.materialCount > 0
                    ? `자료 ${row.materialCount}개`
                    : "준비 중"}
                </span>
                {row.lastUploadedAt ? (
                  <span>{formatDate(row.lastUploadedAt)}</span>
                ) : null}
              </p>
              <FileList
                base={base}
                studentId={studentId}
                canEdit={canEdit}
                files={files.filter(
                  (file) => row.roundId && file.roundId === row.roundId,
                )}
              />
              {!canEdit ? null : roundId && row.status === "등록" ? (
                <UploadField
                  base={base}
                  studentId={studentId}
                  label={name}
                  kind={entry.kind}
                  item={entry.item}
                  roundId={roundId}
                />
              ) : (
                <p className="text-muted-foreground">
                  {entry.kind === "옵션"
                    ? "본사에서 옵션을 등록하면 올릴 수 있어요"
                    : "본사에서 회차 항목을 만들면 올릴 수 있어요"}
                </p>
              )}
            </fieldset>
          );
        }),
      )}
    </div>
  );
}
