// POST /api/console/change-password 계약. 로그인한 교사가 현재 비밀번호를 확인하고 새 비밀번호로 바꾼다.
// 응답 세션은 새 비밀번호로 만든 세션이고, 클라이언트가 setSession 한다. 잠금(429 LOCKED)은 Retry-After 헤더와 같은 값을 retryAfterSeconds 로 싣는다.

import { z } from "zod";

/** 브라우저가 보내는 모양. */
export type ChangePasswordRequest = z.input<typeof changePasswordRequestSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string(),
  newPassword: z.string(),
});

/** 새 비밀번호로 만든 세션. first-password 도 같은 모양을 돌려준다. */
export const passwordSessionSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_at: z.number(),
});

export const changePasswordResponseSchema = z.object({
  session: passwordSessionSchema,
});

/** 429 LOCKED problem 의 확장 멤버. */
export const lockedProblemSchema = z.object({
  retryAfterSeconds: z.number().int().positive(),
});
