// GET /api/console/enrollment/summary 응답 계약. W7 이용현황: 반마다 재학생 총원, 정원, 서비스별 이용 인원이다(학생 이름은 담지 않는다).

import { z } from "zod";

export type EnrollmentSummary = z.output<typeof summaryResponseSchema>;
export type ClassRow = z.output<typeof summaryClassSchema>;

export const summaryClassSchema = z.object({
  classId: z.string(),
  /** 학년 없는 다학년 학급은 null. */
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string(),
  homeroomName: z.string().nullable(),
  total: z.number(),
  /** 명단만 올라온 가입 전(미가입) 학생 수. 총원에 들지 않는다. */
  pendingCount: z.number(),
  capacity: z.number().nullable(),
  joined: z.number(),
  services: z.object({
    diagnosis: z.number(),
    goal: z.number(),
    growth: z.number(),
    performance: z.number(),
    selfeval: z.number(),
    inquiry: z.number(),
  }),
  goalRateAvg: z.number().nullable(),
});

export const summaryResponseSchema = z.object({
  /** 보는 사람의 시간대 기준 오늘(YYYY-MM-DD). */
  asOf: z.string(),
  orgType: z.string().nullable(),
  classes: z.array(summaryClassSchema),
});
