// 동시 로그인 킥 판정 계약. GET /api/session-check 의 응답 스키마와 problem code.
// 200 은 돌려줄 값이 없다. 폐기된 세션은 401 SESSION_REVOKED, 그 밖의 인증 실패는 401 UNAUTHENTICATED(PROBLEM_CODE)다.

import { z } from "zod";

export const SESSION_CHECK_CODE = {
  SESSION_REVOKED: "SESSION_REVOKED",
} as const;

export const sessionCheckResponse = z.looseObject({});
