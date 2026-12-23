// 위닝 가입 완료 계약. POST /api/signup/complete-profile: complete_signup_profile RPC 를 로그인한 본인 토큰으로 부른다.
// 필드 검증은 RPC 가 맡는다(오류 문구가 raise 한 코드 문자열 그대로 detail 에 실린다).
// 선택 칸은 키를 빼면 RPC 의 DEFAULT 가 쓰인다.

import { z } from "zod";

/** 브라우저가 보내는 모양. */
export type CompleteProfileBody = z.input<typeof completeProfileBody>;

export const SIGNUP_PROFILE_ERROR = {
  /** RPC 가 가입을 거절했다. detail 은 raise 한 문구, sqlstate 는 확장 멤버. */
  REJECTED: "SIGNUP_PROFILE_REJECTED",
  /** RPC 가 성공 payload 를 주지 않았다. */
  RESULT_UNREADABLE: "SIGNUP_PROFILE_RESULT_UNREADABLE",
} as const;

export const completeProfileBody = z.object({
  name: z.string(),
  username: z.string(),
  phone: z.string(),
  email: z.string(),
  /** 학부모는 지역, 재학 구분, 학교명을 받지 않아 빈 문자열이다. RPC 는 빈 문자열과 null 을 같게 읽는다(trim(coalesce(값, ''))). */
  region: z.string(),
  schoolType: z.string(),
  schoolName: z.string(),
  memberType: z.string(),
  termsServiceAgreed: z.boolean(),
  privacyRequiredAgreed: z.boolean(),
  identityRequiredAgreed: z.boolean(),
  privacyOptionalAgreed: z.boolean(),
  marketingAgreed: z.boolean(),
  adsAgreed: z.boolean(),
  guardianPhone: z.string().optional(),
  guardianConsent: z.boolean().optional(),
  identityRequestId: z.string().optional(),
  /** YYYY-MM-DD. */
  birthDate: z.string().optional(),
  gender: z.string().optional(),
  orgCode: z.string().optional(),
});

export const completeProfileResponseSchema = z.looseObject({
  linkCode: z.string().nullable(),
});
