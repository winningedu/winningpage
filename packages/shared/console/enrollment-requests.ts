// GET /api/console/enrollment-requests 응답 계약. W13 승인 대기 목록이다(이름은 담임만 실명, 그 밖에는 서버가 가린다).

import { z } from "zod";
import { pageParam } from "#shared/common/pagination.js";

export type PendingRequest = z.output<typeof requestItemSchema>;

export const requestsQuerySchema = z.object({
  page: pageParam,
  pageSize: z
    .string()
    .regex(/^[1-9]\d*$/)
    .optional(),
});

/** 학년, 그룹, 반, 번호 한 자리. 도착 학급이 없는 신청이면 그룹과 반이 null 이다. */
export const slotSchema = z.object({
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
});

const requestItemSchema = z.object({
  changeId: z.string(),
  studentId: z.string(),
  studentName: z.string(),
  from: slotSchema,
  to: slotSchema,
  gradeChanges: z.boolean(),
  createdAt: z.string(),
});

export const requestsResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
  items: z.array(requestItemSchema),
});
