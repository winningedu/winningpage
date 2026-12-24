// POST /api/console/classes/delete 요청과 응답 계약. 빈 반 삭제(QA 51)다.

import { z } from "zod";

export const deleteRequestSchema = z.object({
  classId: z.string().min(1),
});

export const deleteResponseSchema = z.object({});
