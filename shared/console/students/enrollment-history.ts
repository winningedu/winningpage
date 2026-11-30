// GET /api/console/students/enrollment-history?studentId= 계약(W13a 학년도별 이력 창).
// 응답: 학생 이름(실명), 연결된 서비스 키, 학년도별 학년, 그룹, 반, 번호, 코칭을 열 수 있는지.

import { z } from "zod";

export const enrollmentHistoryQuerySchema = z.object({
  studentId: z.string().min(1),
});

export const enrollmentHistoryResponseSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  linkedServices: z.array(z.string()),
  years: z.array(
    z.object({
      schoolYear: z.number(),
      grade: z.string().nullable(),
      groupName: z.string().nullable(),
      className: z.string().nullable(),
      number: z.number().nullable(),
      current: z.boolean(),
    }),
  ),
  canOpenCoaching: z.boolean(),
});
