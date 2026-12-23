// POST /api/console/teachers/register 요청, 응답 계약. 담임 선생님 한 명 등록(W14b)이 쓴다. 담당 변경(assignments)도 학급 입력을 같이 쓴다.

import { z } from "zod";

export type RegisterRequest = z.input<typeof registerRequestSchema>;
export type RegisterClass = z.input<typeof registerClassSchema>;

/** 학년이 null 이면 다학년 학급(학원)이다. */
export const registerClassSchema = z.object({
  grade: z.string().nullable(),
  name: z.string(),
  groupId: z.string().optional(),
});

export const registerRequestSchema = z.object({
  name: z.string(),
  phone: z.string(),
  classes: z.array(registerClassSchema).optional(),
});

/** 임시 비밀번호와 안내 발송 결과(sendStatus)는 이번에 새로 계정을 발급한 경우에만 있다. */
export const registerResponseSchema = z.object({
  teacherId: z.string(),
  loginId: z.string(),
  verdict: z.string(),
  tempPassword: z.string().optional(),
  sendStatus: z.enum(["sent", "failed", "skipped"]).optional(),
});
