// 헤더 프로필 계약. GET /api/mypage/header-profile 의 응답 스키마.
// 헤더 이름 칩과 로그인 상태 판정이 쓰는 칸만 싣는다. 행이 없으면 profile 이 null 이다.

import { z } from "zod";

export const headerProfileResponse = z.looseObject({
  profile: z
    .looseObject({
      id: z.string(),
      name: z.string().nullable(),
      email: z.string().nullable(),
      username: z.string().nullable(),
      member_type: z.string().nullable(),
      role: z.string(),
    })
    .nullable(),
});
