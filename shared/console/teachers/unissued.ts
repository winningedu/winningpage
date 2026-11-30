// GET /api/console/teachers/unissued 응답 계약. 계정이 아직 없는 담임 목록(W16b, 교 #129)이다.

import { z } from "zod";

export type UnissuedTeacher = z.output<typeof unissuedTeacherSchema>;

export const unissuedTeacherSchema = z.object({
  id: z.string(),
  name: z.string(),
  phoneLast4: z.string(),
  classes: z.array(
    z.object({
      grade: z.string().nullable(),
      groupName: z.string().nullable(),
      name: z.string(),
    }),
  ),
});

export const unissuedResponseSchema = z.object({
  items: z.array(unissuedTeacherSchema),
});
