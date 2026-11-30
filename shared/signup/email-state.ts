// 가입 이메일 상태 조회 계약. POST /api/signup/email-state { email }: check_email_signup_state 를 부른다.
// 계정이 없는 상태에서 부르므로 인증이 없다.

import { z } from "zod";

export const EMAIL_SIGNUP_STATE = {
  AVAILABLE: "available",
  RESUMABLE_UNVERIFIED: "resumable_unverified",
  RESUMABLE_VERIFIED: "resumable_verified",
  TAKEN: "taken",
} as const;

export const emailStateBody = z.object({
  email: z.string({ error: "이메일을 입력해 주세요." }),
});

export const emailStateResponseSchema = z.looseObject({
  state: z.enum([
    EMAIL_SIGNUP_STATE.AVAILABLE,
    EMAIL_SIGNUP_STATE.RESUMABLE_UNVERIFIED,
    EMAIL_SIGNUP_STATE.RESUMABLE_VERIFIED,
    EMAIL_SIGNUP_STATE.TAKEN,
  ]),
});
