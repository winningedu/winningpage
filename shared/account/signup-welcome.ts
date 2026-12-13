// 가입 직후 축하 쿠폰과 안내 알림톡 계약. POST /api/signup-welcome (본문 없음, Bearer 토큰).
// 실패가 가입을 막지 않는다: 발급과 발송 실패는 200 안의 필드로 돌려준다.

import { z } from "zod";

/** problem code. 옛 응답의 reason 문자열을 그대로 쓴다. */
export const SIGNUP_WELCOME_ERROR = {
  NOT_AUTHENTICATED: "not_authenticated",
  PROFILE_LOOKUP_FAILED: "profile_lookup_failed",
} as const;

export const signupWelcomeResponseSchema = z.looseObject({
  skipped: z.boolean(),
  /** 건너뛴 이유(schoolmentor, not_parent, no_profile, no_coupon,
   * grant_lookup_failed). 발송까지 갔으면 없다. */
  reason: z.string().optional(),
  /** 알림톡 발송 결과(sendAndLog 의 status). 건너뛴 응답에는 없다. */
  send: z.string().optional(),
  /** 이번에 발급한 쿠폰 수. 발급이 실패하면 null. 건너뛴 응답에는 없다. */
  grantedCount: z.number().nullable().optional(),
});
