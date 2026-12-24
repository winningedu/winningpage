// 학습진단 입결 컷 고르기. apps/web/src/lib/diagnosisAdmissionCuts.ts 가 브라우저에서 하던 일을 서버로 옮긴 것이다.
// 컷(grade_50 또는 grade_70) 보유 행 중 가장 최근 연도, 같은 연도면 variant_seq 오름차순 첫 행(원본에 같은 자연키가 중복돼 어느 쪽이 맞는지 알 수 없어 결정론적으로만 고른다).
// 최종등록자 평균은 정본 입결에 없어 finalAvg 는 항상 null 이다(apps/web/src/lib/diagnosisAdmissionCuts.ts 헤더 주석의 실측 근거).

import type { admissionCut } from "@winning/shared/diagnosis/admission-cuts.js";
import type { z } from "zod";

export interface CutCandidate {
  result_year: number;
  grade_50: number | null;
  grade_70: number | null;
  variant_seq: number | null;
}

const isUsableNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function pickLatestCut(
  rows: CutCandidate[],
): z.output<typeof admissionCut> | null {
  const withCuts = rows.filter(
    (row) => isUsableNumber(row.grade_50) || isUsableNumber(row.grade_70),
  );
  if (withCuts.length === 0) return null;
  const target = withCuts.reduce((best, row) => {
    if (row.result_year !== best.result_year)
      return row.result_year > best.result_year ? row : best;
    return (row.variant_seq ?? 0) < (best.variant_seq ?? 0) ? row : best;
  });
  return {
    cut50: isUsableNumber(target.grade_50) ? target.grade_50 : null,
    cut70: isUsableNumber(target.grade_70) ? target.grade_70 : null,
    finalAvg: null,
    year: target.result_year,
  };
}
