// PATCH /api/console/teachers/name 요청, 응답 계약. 선생님 이름 수정(교 #117)이 쓴다.

import { z } from "zod";

export type NameRequest = z.input<typeof nameRequestSchema>;

export const nameRequestSchema = z.object({
  teacherId: z.string().min(1),
  name: z.string().trim().min(1),
});

export const nameResponseSchema = z.object({});
