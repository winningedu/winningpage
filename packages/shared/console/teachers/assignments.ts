// POST /api/console/teachers/assignments 요청, 응답 계약. 담당 학급 변경(W16a, 교 #232)이 쓴다.

import { z } from "zod";
import { registerClassSchema } from "#shared/console/teachers/register.js";

export type AssignmentsRequest = z.input<typeof assignmentsRequestSchema>;

export const assignmentsRequestSchema = z.object({
  teacherId: z.string().min(1),
  add: z.array(registerClassSchema).optional(),
  removeClassIds: z.array(z.string().min(1)).optional(),
  primaryClassId: z.string().nullable().optional(),
});

export const assignmentsResponseSchema = z.object({});
