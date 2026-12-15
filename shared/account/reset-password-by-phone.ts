// 휴대폰 인증으로 비밀번호 재설정 계약. POST /api/reset-password-by-phone 의 요청, 응답 스키마와 실패 코드.

import { z } from "zod";

/** 실패 응답의 code. 문구는 detail 로 간다. */
export const RESET_PASSWORD_ERROR = {
  INVALID_PHONE: "invalid_phone",
  INVALID_PASSWORD: "invalid_password",
  PHONE_NOT_VERIFIED: "phone_not_verified",
  ACCOUNT_NOT_FOUND: "account_not_found",
  CHOOSE_ACCOUNT: "choose_account",
  MULTIPLE_ACCOUNTS: "multiple_accounts",
  PASSWORD_PWNED: "password_pwned",
  UPDATE_FAILED: "update_failed",
  REVOKE_FAILED: "revoke_failed",
} as const;

// 번호와 비밀번호의 형식은 서버가 본다(번호는 숫자만 남긴 뒤). 모양이 틀린 값은 각각 invalid_phone, invalid_password 로 답한다.
// accountId 가 문자열이 아니면 보내지 않은 것으로 본다.
export const resetPasswordByPhoneBody = z.object({
  phone: z.unknown().optional(),
  password: z.string().optional().catch(undefined),
  accountId: z.string().optional().catch(undefined),
});

export const resetPasswordResponseSchema = z.discriminatedUnion("found", [
  z.looseObject({
    found: z.literal(false),
    detail: z.string(),
    adminAccount: z.boolean().optional(),
  }),
  z.looseObject({
    found: z.literal(true),
    masked_email: z.string(),
    via: z.enum(["phone", "guardian_phone"]),
  }),
]);

// adminAccount 는 이 번호를 관리자 계정도 쓴다는 뜻이다. 그 계정의 정보는 싣지 않고, 비밀번호는 이메일 링크로만 바꾼다.

/** 409 multiple_accounts 의 확장 멤버. 학부모 번호로 등록된 계정이 여럿이라 이메일 재설정으로 안내한다. */
export const multipleAccountsProblemSchema = z.looseObject({
  masked_emails: z.array(z.string()),
  adminAccount: z.boolean().optional(),
});

/** 409 choose_account 의 확장 멤버. 번호로 가입한 계정이 여럿이라 고르게 한다. maskedId 는 가린 이메일, 선생님만 가린 로그인 아이디다. */
export const chooseAccountProblemSchema = z.looseObject({
  accounts: z.array(
    z.looseObject({
      accountId: z.string(),
      maskedId: z.string(),
      tenantName: z.string().nullable(),
    }),
  ),
  adminAccount: z.boolean().optional(),
});
