// 휴대폰 인증번호 검증 계약. POST /api/verify-phone-code 의 요청, 응답 스키마와 오류 code.
// 오류는 problem 이고 code 는 브라우저가 비교하는 값이다(apps/web/src/lib/phoneVerification.ts).

import { z } from "zod";

export const verifyPhoneCodeBody = z.object({
  phone: z.string(),
  code: z.string(),
  // 주면 대상 인증 건의 purpose 와 같을 때만 통과한다.
  purpose: z.string().optional(),
});

export const verifyPhoneCodeResponseSchema = z.looseObject({
  verified: z.literal(true),
});

export const VERIFY_PHONE_CODE_ERROR = {
  INVALID_PHONE: "invalid_phone",
  INVALID_CODE_FORMAT: "invalid_code_format",
  CODE_NOT_FOUND: "code_not_found",
  PURPOSE_MISMATCH: "purpose_mismatch",
  CODE_EXPIRED: "code_expired",
  TOO_MANY_ATTEMPTS: "too_many_attempts",
  CODE_MISMATCH: "code_mismatch",
  UNKNOWN: "unknown",
} as const;

/** code_mismatch 오류가 싣는 확장 멤버. */
export const codeMismatchExtraSchema = z.looseObject({
  remaining_attempts: z.number(),
});
