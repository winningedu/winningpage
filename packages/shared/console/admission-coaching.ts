// GET /api/console/admission-coaching 계약(W10 입시 상담코칭). 입시를 앞둔 중3, 고3 학생만 현재 학년도 학년, 반, 번호 순으로 준다.
// hasGrade3InScope 는 범위 안에 중3, 고3 학급(학년 없는 다학년 학급 포함)이 하나라도 있는지다. 없으면 화면이 안내만 보인다.
// 상담 상태(counselStatus)는 현재 학년도 상태 행이 없으면 unset 이고 변경 일자(counselChangedAt)는 null 이다.

import { z } from "zod";
import { counselStatusSchema } from "#shared/console/counsel-status.js";
import { pageQuerySchema, urgencySchema } from "#shared/console/students.js";

export type AdmissionItem = z.output<typeof admissionItemSchema>;

export const ADMISSION_GRADES = ["중3", "고3"] as const;

export const admissionQuerySchema = pageQuerySchema.extend({
  grade: z.enum(ADMISSION_GRADES).optional(),
  groupId: z.string().optional(),
  classId: z.string().optional(),
});

const targetSchema = z.object({
  university: z.string(),
  department: z.string(),
});

const admissionItemSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  grade: z.string(),
  groupName: z.string().nullable(),
  className: z.string(),
  number: z.number().nullable(),
  idealTarget: targetSchema.nullable(),
  minTarget: targetSchema.nullable(),
  execScore: z.number().nullable(),
  urgency: urgencySchema.nullable(),
  counselStatus: counselStatusSchema,
  counselChangedAt: z.string().nullable(),
});

export const admissionResponseSchema = z.object({
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
  hasGrade3InScope: z.boolean(),
  items: z.array(admissionItemSchema),
});
