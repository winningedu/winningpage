// 발급 계정의 처음 로그인 계약. POST /api/auth/first-login 의 요청, 응답 스키마와 실패 코드.
// 로그인과 같은 401 INVALID, 429 LOCKED, 503 RETRY, 403 TEMP_PASSWORD_EXPIRED 는 LOGIN_ERROR 를 쓴다.

import { z } from "zod";
import { loginBody, loginResponseSchema } from "#shared/auth/login.js";

export const FIRST_LOGIN_ERROR = {
  /** 400. 새 비밀번호 규칙 위반. 자리를 잡기 전에 막고 로그인 실패로 세지 않는다. */
  PASSWORD_TOO_SHORT: "PASSWORD_TOO_SHORT",
  PASSWORD_TOO_LONG: "PASSWORD_TOO_LONG",
  PASSWORD_NO_LETTER: "PASSWORD_NO_LETTER",
  PASSWORD_NO_DIGIT: "PASSWORD_NO_DIGIT",
  PASSWORD_SAME_AS_TEMP: "PASSWORD_SAME_AS_TEMP",
  /** 400. 유출된 적 있는 비밀번호. 같은 임시 비밀번호로 다시 보낼 수 있다. */
  PASSWORD_PWNED: "PASSWORD_PWNED",
  /** 409. 그사이 다른 요청이나 다시 발급이 있었다. 다시 로그인한다. */
  FIRST_LOGIN_RETRY: "FIRST_LOGIN_RETRY",
  /** 409. 새 비밀번호는 정해졌고 로그인만 실패했다. 새 비밀번호로 로그인한다. */
  PASSWORD_SET_SIGN_IN: "PASSWORD_SET_SIGN_IN",
  /** 409. 임시 비밀번호를 다시 발급받아야 한다. */
  REISSUE_NEEDED: "REISSUE_NEEDED",
  /** 429. 같은 IP 에서 처음 로그인 요청이 너무 많다. */
  RATE_LIMITED: "RATE_LIMITED",
} as const;

export const firstLoginBody = z.object({
  identifier: loginBody.shape.identifier,
  tempPassword: loginBody.shape.password,
  // 규칙 위반은 서버가 코드별 400 으로 답한다.
  password: z.string({ error: "새 비밀번호를 입력해 주세요." }),
});

export const firstLoginResponseSchema = loginResponseSchema;
