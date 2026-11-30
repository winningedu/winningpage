// GET /api/diagnosis/admission-cuts?universityKey&departmentKey&mainTrack&admissionTrack[&subjectReflection] : 목표 대학 입결 컷 한 건.
// 로그인 없이 읽는다. 활성 행 중 컷(grade_50 또는 grade_70)이 있는 가장 최근 연도 행을 고른다(같은 연도면 variant_seq 오름차순 첫 행).
// subjectReflection 을 생략하면 DB 의 null 행을 뜻한다. 값이 있으면 그 값과 같은 행만 본다.
// cut 이 null 이면 정상 조회했으나 컷이 없는 것이다. finalAvg 는 정본 입결에 최종등록자 평균이 없어 항상 null 이다.

import { z } from "zod";

export const admissionCutsQuery = z.object({
  universityKey: z.string().min(1),
  departmentKey: z.string().min(1),
  mainTrack: z.string().min(1),
  admissionTrack: z.string().min(1),
  subjectReflection: z.string().optional(),
});

export const admissionCut = z.object({
  cut50: z.number().nullable(),
  cut70: z.number().nullable(),
  finalAvg: z.null(),
  year: z.number(),
});

export const admissionCutsResponse = z.object({
  cut: admissionCut.nullable(),
});

export type AdmissionCut = z.output<typeof admissionCut>;
