// GET /api/console/graduates 응답 계약. W13 졸업생 탭(관리자). 졸업한 지 2년 안의 학생만 보이고 이름은 서버가 가린다.

import { z } from "zod";

export type GraduateItem = z.output<typeof graduateItemSchema>;

export const graduatesQuerySchema = z.object({
  /** 졸업 학년도. 없거나 빈 값이면 가장 최근 졸업 학년도. */
  year: z
    .string()
    .regex(/^\d{4}$/)
    .or(z.literal(""))
    .optional(),
  /** 이름 부분 일치(실명 기준). */
  q: z.string().optional(),
  page: z
    .string()
    .regex(/^[1-9]\d*$/)
    .optional(),
  pageSize: z
    .string()
    .regex(/^[1-9]\d*$/)
    .optional(),
});

export const graduateItemSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  graduatedYear: z.number(),
  last: z.object({
    grade: z.string().nullable(),
    className: z.string().nullable(),
    number: z.number().nullable(),
  }),
  history: z.array(
    z.object({
      schoolYear: z.number(),
      grade: z.string().nullable(),
      className: z.string().nullable(),
    }),
  ),
});

export const graduatesResponseSchema = z.object({
  /** 쓴 졸업 학년도. 졸업생이 없으면 null. */
  year: z.number().nullable(),
  /** 필터와 상관없이 보이는 졸업 학년도 전부(최근 순). */
  years: z.array(z.number()),
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
  items: z.array(graduateItemSchema),
});
