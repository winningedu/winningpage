// 선생님 비밀번호 찾기 계약. POST /api/auth/teacher-reset-password 의 요청, 응답 스키마와 실패 코드.
// 휴대폰 번호의 형식(휴대폰 번호 정규화)은 서버 핸들러가 본다.

import { z } from "zod";

export const TEACHER_RESET_BAD_REQUEST_MESSAGE = "입력한 내용을 확인해 주세요.";

/** teachers.login_id 의 CHECK 제약과 같은 형식. */
const LOGIN_ID_PATTERN = /^[A-HJ-KM-NP-Z2-9]{14}$/;

/** 비밀번호 규칙 위반(PASSWORD_*)과 유출 비밀번호(PASSWORD_PWNED) 코드는 각각 서버 규칙과 pwnedPassword 가 정한다. */
export const TEACHER_RESET_ERROR = {
  VERIFICATION_EXPIRED: "VERIFICATION_EXPIRED",
  TEACHER_NOT_MATCHED: "TEACHER_NOT_MATCHED",
  SAVE_FAILED: "SAVE_FAILED",
  PASSWORD_CHANGED_REVOKE_FAILED: "PASSWORD_CHANGED_REVOKE_FAILED",
} as const;

const message = { error: TEACHER_RESET_BAD_REQUEST_MESSAGE };

export const teacherResetPasswordBody = z.object({
  loginId: z
    .string(message)
    .transform((value) => value.trim().toUpperCase())
    .refine((value) => LOGIN_ID_PATTERN.test(value), message),
  phone: z.string(message),
  password: z.string(message),
});

export const teacherResetPasswordResponseSchema = z.looseObject({});
