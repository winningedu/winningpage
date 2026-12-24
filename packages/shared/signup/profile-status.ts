// 가입 직전 프로필 확인 계약. GET /api/signup/profile-status: 로그인한 본인 profiles 행의 email, member_type.
// 이메일 인증을 마친 계정이 이미 가입을 끝냈는지 보는 데 쓴다(둘 다 있으면 가입 완료). 행이 없으면 둘 다 null 이다.

import { z } from "zod";

export const profileStatusResponseSchema = z.looseObject({
  email: z.string().nullable(),
  memberType: z.string().nullable(),
});
