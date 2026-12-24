// POST /api/console/first-password 계약. 임시 비밀번호 상태의 교사가 첫 비밀번호를 정한다. 응답은 change-password 와 같은 새 세션이다.

import { z } from "zod";
import { passwordSessionSchema } from "#shared/console/change-password.js";

/** 브라우저가 보내는 모양. */
export type FirstPasswordRequest = z.input<typeof firstPasswordRequestSchema>;

export const firstPasswordRequestSchema = z.object({ password: z.string() });

export const firstPasswordResponseSchema = z.object({
  session: passwordSessionSchema,
});
