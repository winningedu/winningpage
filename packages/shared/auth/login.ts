// 로그인 계약. POST /api/auth/login 의 요청, 응답 스키마와 실패 코드.

import { z } from "zod";

const MAX_IDENTIFIER_LENGTH = 100;
export const MAX_PASSWORD_LENGTH = 256;

const LOGIN_BAD_REQUEST_MESSAGE = "아이디와 비밀번호를 입력해 주세요.";

/** 실패 응답의 code. 브라우저는 문구(detail)를 그대로 보여 준다. */
export const LOGIN_ERROR = {
  INVALID: "INVALID",
  LOCKED: "LOCKED",
  EMAIL_NOT_CONFIRMED: "EMAIL_NOT_CONFIRMED",
  RETRY: "RETRY",
  CLIENT_IP_MISSING: "CLIENT_IP_MISSING",
  /** 발급 계정의 임시 비밀번호가 맞다. 화면은 새 비밀번호를 받아 /api/auth/first-login 으로 보낸다. */
  FIRST_LOGIN_REQUIRED: "FIRST_LOGIN_REQUIRED",
  TEMP_PASSWORD_EXPIRED: "TEMP_PASSWORD_EXPIRED",
} as const;

/** 요청 IP 를 못 읽으면 잠금 열쇠(계정, IP 쌍)를 만들 수 없어 막는다. send-phone-code 와 같은 문구다. */
export const LOGIN_CLIENT_IP_MISSING_MESSAGE =
  "요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.";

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
