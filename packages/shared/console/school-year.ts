// GET /api/console/school-year 계약(W11 학년도 넘기기의 상태). 학교 관리자와 본사 대행만, 기관은 행위자에서 정한다.
//   toYear       이번에 넘어갈 학년도. 달력의 학년도(3월 시작, 기관 시간대)와 기관의 다음 학년도 중 이른 쪽이다.
//   rolledOver   기관의 학년도가 이미 달력의 학년도면 true.
//   mode         rollover(학년 +1 과 졸업) 또는 midyear(학년은 두고 그룹, 반, 번호만). 서버가 정한다.
//   lastRollover 이번 학년도로 넘긴 마지막 기록(시각, 졸업과 진급 수). 아직이면 null.

import { z } from "zod";

export type SchoolYear = z.output<typeof schoolYearResponseSchema>;

export const schoolYearResponseSchema = z.object({
  schoolYear: z.number(),
  toYear: z.number(),
  rolledOver: z.boolean(),
  mode: z.enum(["rollover", "midyear"]),
  gradeCounts: z.array(z.object({ grade: z.string(), count: z.number() })),
  graduatingGrades: z.array(z.string()),
  lastRollover: z
    .object({
      at: z.string(),
      graduated: z.number(),
      promoted: z.number(),
    })
    .nullable(),
});
