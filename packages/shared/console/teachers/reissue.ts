// POST /api/console/teachers/reissue 요청, 응답 계약. 임시 비밀번호 재발급(사 #148, 결정 16)이 쓴다.

import { z } from "zod";

export type ReissueRequest = z.input<typeof reissueRequestSchema>;

export const reissueRequestSchema = z.object({
  teacherId: z.string().min(1),
});

/** 임시 비밀번호는 이 응답에만 한 번 실린다. */
export const reissueResponseSchema = z.object({
  tempPassword: z.string(),
});
