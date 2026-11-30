// 로그인 계약. POST /api/auth/login 의 요청, 응답 스키마와 실패 코드.

import { z } from "zod";

export const MAX_IDENTIFIER_LENGTH = 100;
export const MAX_PASSWORD_LENGTH = 256;

export const LOGIN_BAD_REQUEST_MESSAGE = "아이디와 비밀번호를 입력해 주세요.";

/** 실패 응답의 code. 브라우저는 문구(detail)를 그대로 보여 준다. */
export const LOGIN_ERROR = {
  INVALID: "INVALID",
  LOCKED: "LOCKED",
  EMAIL_NOT_CONFIRMED: "EMAIL_NOT_CONFIRMED",
  RETRY: "RETRY",
} as const;

const message = { error: LOGIN_BAD_REQUEST_MESSAGE };

export const loginBody = z.object({
  identifier: z
    .string(message)
    .refine(
      (value) =>
        value.trim().length > 0 && value.length <= MAX_IDENTIFIER_LENGTH,
      message,
    ),
  password: z
    .string(message)
    .refine(
      (value) => value.length > 0 && value.length <= MAX_PASSWORD_LENGTH,
      message,
    ),
});

export const loginResponseSchema = z.looseObject({
  session: z.looseObject({
    access_token: z.string(),
    refresh_token: z.string(),
    expires_at: z.number(),
  }),
  mustChangePassword: z.boolean(),
  isTeacher: z.boolean(),
});
