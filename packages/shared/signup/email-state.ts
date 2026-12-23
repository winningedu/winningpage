// 가입 이메일 상태 조회 계약. POST /api/signup/email-state { email }: check_email_signup_state 를 부른다.
// 계정이 없는 상태에서 부르므로 인증이 없다.

import { z } from "zod";

export const EMAIL_SIGNUP_STATE = {
  AVAILABLE: "available",
  RESUMABLE_UNVERIFIED: "resumable_unverified",
  RESUMABLE_VERIFIED: "resumable_verified",
  TAKEN: "taken",
} as const;

/** 실패 응답의 code. */
export const EMAIL_STATE_ERROR = {
  CLIENT_IP_MISSING: "CLIENT_IP_MISSING",
  RATE_LIMITED: "RATE_LIMITED",
} as const;

/** IP 당 한도(1시간 60회)에 닿았을 때 서버 detail 이자, 문구가 비어 와도 브라우저가 보여 주는 안내. */
export const EMAIL_STATE_RATE_LIMITED_MESSAGE =
  "인증번호 요청이 많아 잠시 막혔어요. 1시간 뒤 다시 시도해 주세요.";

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
