// POST /api/console/teachers/status 요청, 응답 계약. 선생님 활성화, 비활성화(교 #128, #150)가 쓴다.

import { z } from "zod";

export type StatusRequest = z.input<typeof statusRequestSchema>;

export const statusRequestSchema = z.object({
  teacherId: z.string().min(1),
  status: z.enum(["active", "inactive"]),
});

export const statusResponseSchema = z.object({});
