// GET /api/diagnosis/admission-tracks?universityKey=...&departmentKey=... : 학과 하나의 입결 원본 행(전형 유형, 세부 전형명, 반영교과 파생용).
// 로그인 없이 읽는다. 활성 행(is_active = true)만 준다(admission_results 읽기 정책이 anon 에 주는 범위와 같다).
// 열은 옛 브라우저 코드가 고르던 6개뿐이다.

import { z } from "zod";

export const admissionTracksQuery = z.object({
  universityKey: z.string().min(1),
  departmentKey: z.string().min(1),
});

export const admissionTrackRow = z.object({
  result_year: z.number(),
  main_track: z.string().nullable(),
  admission_track: z.string().nullable(),
  subject_reflection: z.string().nullable(),
  grade_50: z.number().nullable(),
  grade_70: z.number().nullable(),
});

export const admissionTracksResponse = z.object({
  items: z.array(admissionTrackRow),
});

export type AdmissionTrackRow = z.output<typeof admissionTrackRow>;
