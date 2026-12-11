// GET /api/console/students/detail?studentId= 계약(W6a 학생 상세). 이름은 실명이다(목록에서만 가린다).

import { z } from "zod";
import { serviceKeySchema } from "#shared/console/students.js";

const slotSchema = z.object({
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
});

export const studentDetailQuerySchema = z.object({
  studentId: z.string().min(1),
});

export const studentDetailResponseSchema = z.object({
  studentId: z.string(),
  name: z.string(),
  joinedAt: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  flagged: z.boolean(),
  enrollment: slotSchema.extend({
    classId: z.string().nullable(),
    homeroomName: z.string().nullable(),
  }),
  extraClasses: z.array(
    z.object({ classId: z.string(), className: z.string() }),
  ),
  canManageExtraClasses: z.boolean(),
  summaries: z.record(serviceKeySchema, z.string().nullable()),
  history: z.array(slotSchema.extend({ schoolYear: z.number() })),
  services: z.record(serviceKeySchema, z.boolean()),
  usage: z.array(
    z.object({
      key: serviceKeySchema,
      monthUsed: z.number().nullable(),
      monthLimit: z.number().nullable(),
      monthRemaining: z.number().nullable(),
      termUsed: z.number().nullable(),
      termLimit: z.number().nullable(),
      termRemaining: z.number().nullable(),
    }),
  ),
});
