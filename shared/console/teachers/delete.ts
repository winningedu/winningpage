// POST /api/console/teachers/delete 요청, 응답 계약. 선생님 삭제, 한 명 또는 여러 명(교 #118, #211)이 쓴다.

import { z } from "zod";

export type DeleteRequest = z.input<typeof deleteRequestSchema>;

export const deleteRequestSchema = z.object({
  teacherIds: z.array(z.string().min(1)).min(1),
});

export const deleteResponseSchema = z.object({
  deleted: z.number().int(),
  /** 삭제한 선생님들의 담당 학급에 있던 재학생 수(W14d 안내). */
  activeStudents: z.number().int(),
});
