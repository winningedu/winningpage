// GET /api/console/students/history 계약(W13 학생 조회와 이력). 학생 한 줄은 학년도별 이력과 직접 변경 창에 넘길 학적을 함께 가진다.
// 응답: 쪽 정보(total, page, pageCount)와 items.

import { z } from "zod";
import { pageQuerySchema } from "#shared/console/students.js";

export type StudentItem = z.output<typeof studentItemSchema>;

export const studentHistoryQuerySchema = pageQuerySchema.extend({
  grade: z.string().optional(),
  groupId: z.string().optional(),
  classId: z.string().optional(),
  q: z.string().optional(),
});

const studentItemSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  history: z.array(
    z.object({
      schoolYear: z.number(),
      grade: z.string().nullable(),
      groupName: z.string().nullable(),
      className: z.string().nullable(),
    }),
  ),
  servicesUsed: z.number(),
  servicesTotal: z.number(),
  enrollment: z.object({
    grade: z.string().nullable(),
    groupId: z.string().nullable(),
    classId: z.string().nullable(),
    className: z.string().nullable(),
    number: z.number().nullable(),
    version: z.number(),
  }),
});

export const studentHistoryResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
  items: z.array(studentItemSchema),
});
