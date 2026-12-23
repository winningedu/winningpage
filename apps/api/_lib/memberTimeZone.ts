// 개월 경계를 자를 때 쓰는 회원 시간대(profiles.time_zone) 검사. growth, selfeval, service-credit 라우트가 함께 쓴다.

import { isValidTimeZone } from "@winning/core/time/zone.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

/** 올바른 IANA 이름이 아니면 대체값 없이 409 로 막는다. */
export function requireMemberTimeZone(tz: unknown): string {
  if (!isValidTimeZone(tz)) {
    throw new ProblemError(
      409,
      "회원 시간대가 올바르지 않아 만료일을 계산할 수 없습니다.",
      PROBLEM_CODE.INVALID_TIME_ZONE,
    );
  }
  return tz;
}
