// 학생 연결코드 계약. GET /api/mypage/link-code(지금 쓰는 코드), POST /api/mypage/link-code(재발급)의 응답 스키마와 problem code.

import { z } from "zod";

export const LINK_CODE_ERROR = {
  NOT_A_STUDENT: "not_a_student",
} as const;

/** 활성 코드가 없으면 code 가 null 이다. */
export const linkCodeResponse = z.looseObject({
  code: z.string().nullable(),
});

export const reissueLinkCodeResponse = z.looseObject({
  code: z.string(),
});
