// GET /api/console/dashboard 계약(W5 대시보드 집계). 범위 안 학생의 서비스 이용, 목표시간 달성율 3단계, 서비스별 인원.
// 쿼리 grade 는 학년 또는 다학년(mixed), groupId 와 classId 로 좁힌다. 응답에는 학생 이름이 없다.

import { z } from "zod";
import { enrollmentGradeSchema } from "#shared/console/students/enrollment.js";
import { serviceKeySchema } from "#shared/console/students.js";

export type DashboardStats = z.output<typeof dashboardResponseSchema>;

export const dashboardQuerySchema = z.object({
  // 학생의 학년 또는 학급에 학년이 없는 다학년(mixed).
  grade: z.enum(["mixed", ...enrollmentGradeSchema.options]).optional(),
  groupId: z.string().optional(),
  classId: z.string().optional(),
});

export const dashboardResponseSchema = z.object({
  /** 집계 기준일(보는 사람 시간대의 오늘). */
  asOf: z.string(),
  usage: z.object({ usingCount: z.number(), totalCount: z.number() }),
  goal: z.object({
    userCount: z.number(),
    /** 목표 설정일이 없어 달성율이 없는 학생은 뺀 평균(%). 계산할 학생이 없으면 null. */
    average: z.number().nullable(),
    buckets: z.object({ low: z.number(), mid: z.number(), high: z.number() }),
  }),
  services: z.array(z.object({ key: serviceKeySchema, count: z.number() })),
});
