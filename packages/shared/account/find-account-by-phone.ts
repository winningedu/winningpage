// 휴대폰 인증 후 아이디 찾기 계약. POST /api/find-account-by-phone 의 요청, 응답 스키마와 실패 코드.

import { z } from "zod";

/** 실패 응답의 code. 문구는 detail 로 간다. */
export const FIND_ACCOUNT_ERROR = {
  INVALID_PHONE: "invalid_phone",
  PHONE_NOT_VERIFIED: "phone_not_verified",
} as const;

// 번호는 서버가 숫자만 남겨 형식을 본다. 숫자가 아니거나 없는 값도 invalid_phone 으로 답하려고 모양을 좁히지 않는다.
export const findAccountByPhoneBody = z.object({
  phone: z.unknown().optional(),
});

const foundAccountSchema = z.looseObject({
  maskedId: z.string().optional(),
  maskedEmail: z.string().optional(),
  tenantName: z.string().nullable(),
});

export const findAccountByPhoneResponseSchema = z.discriminatedUnion("found", [
  z.looseObject({ found: z.literal(false), detail: z.string() }),
  z.looseObject({
    found: z.literal(true),
    masked_email: z.string(),
    masked_emails: z.array(z.string()),
    accounts: z.array(foundAccountSchema),
    via: z.enum(["phone", "guardian_phone"]),
  }),
]);
