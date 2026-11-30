// 휴대폰 번호 변경 계약. POST /api/change-phone 의 요청, 응답 스키마와 오류 code.
// 오류는 problem 이고 code 는 옛 reason 값이다. 401 문구는 사유마다 다르다.

import { z } from "zod";

export const changePhoneBody = z.object({
  phone: z.string(),
  // self 는 profiles.phone, guardian 은 profiles.guardian_phone 을 바꾼다. 생략하면 self.
  target: z.enum(["self", "guardian"]).optional(),
});

export const changePhoneResponseSchema = z.looseObject({
  phone: z.string(),
  target: z.enum(["self", "guardian"]),
});

export const CHANGE_PHONE_ERROR = {
  INVALID_PHONE: "invalid_phone",
  NOT_AUTHENTICATED: "not_authenticated",
  NOT_VERIFIED: "not_verified",
  PHONE_TAKEN: "phone_taken",
  UNKNOWN: "unknown",
} as const;
